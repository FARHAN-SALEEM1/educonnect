import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";
import { markOverdueForInstitute, sweepOverdueInvoices } from "../src/services/fee.service.js";

/**
 * Marking challans overdue without an admin remembering to press a button.
 *
 * `POST /api/fees/mark-overdue` has always existed and its own comment said it
 * was "intended to be run on a schedule" — nothing ran it. A school's
 * defaulter list, its Fees badges and its reminder run all key off OVERDUE, so
 * until someone pressed the button a family a month late was still filed as
 * merely pending.
 *
 * The sweep is platform-wide, which is the dangerous part: the endpoint
 * refuses to run without an institute precisely because dropping that filter
 * once flipped every pending invoice on the platform and applied one school's
 * late fee to all of them. So these pin that it goes school by school, in each
 * school's own timezone, charges nothing, and cannot be made to charge twice.
 *
 * Two throwaway schools, both deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "SweepSpec123";

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
  patch: (u) => request(app).patch(u).set("Authorization", `Bearer ${t}`),
});

/** The school's own calendar date, which is what "due today" has to mean. */
const dayIn = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + offset * 86_400_000));

let sa, seeded = true;
const schools = {};

/** A school with an admin and one student, ready to be billed. */
const makeSchool = async (key) => {
  const adminEmail = `sweep.${key}.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Sweep ${key} School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `sweep.${key}.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: 50,
    adminName: `Sweep ${key} Admin`,
    adminEmail,
    adminPassword: PASSWORD,
  });
  const id = signup.body.data?.institute?.id;
  if (!id) return null;

  await as(sa).patch(`/api/institutes/${id}/status`).send({ status: "ACTIVE" });
  const admin = await login(adminEmail);
  const student = (
    await as(admin).post("/api/students").send({
      name: `Sweep ${key} Student`,
      grade: "Grade 8",
      section: "A",
      rollNo: `SW-${key}-${stamp}`,
    })
  ).body.data;

  return { id, admin, student };
};

let periodSeq = 0;
/** Issues a challan for a distinct period, so nothing collides. */
const issue = async (school, dueDate) => {
  const period = `2041-${String((periodSeq++ % 12) + 1).padStart(2, "0")}`;
  const res = await as(school.admin)
    .post("/api/fees")
    .send({ studentId: school.student.id, period, amount: 5000, dueDate });
  return res.body.data;
};

const invoice = async (id) =>
  prismaRaw.feeInvoice.findUnique({ where: { id }, select: { status: true, lateFee: true } });

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) {
    seeded = false;
    return;
  }

  for (const key of ["a", "b"]) {
    const school = await makeSchool(key);
    if (!school) {
      seeded = false;
      return;
    }
    schools[key] = school;
  }
}, 90_000);

afterAll(async () => {
  for (const school of Object.values(schools)) {
    await prismaRaw.institute.delete({ where: { id: school.id } }).catch(() => {});
  }
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

const skip = () => requireSetup(seeded, "maintenancesweep");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

describe("the nightly sweep", () => {
  it("marks challans overdue in more than one school in a single pass", async () => {
    if (skip()) return;

    const a = await issue(schools.a, dayIn(-3));
    const b = await issue(schools.b, dayIn(-1));

    const result = await sweepOverdueInvoices();

    expect((await invoice(a.id)).status).toBe("OVERDUE");
    expect((await invoice(b.id)).status).toBe("OVERDUE");
    expect(result.schools).toBeGreaterThanOrEqual(2);
    expect(result.failed).toEqual([]);
  });

  it("leaves a challan whose day has not passed", async () => {
    if (skip()) return;

    const today = await issue(schools.a, dayIn(0));
    const later = await issue(schools.a, dayIn(5));

    await sweepOverdueInvoices();

    expect((await invoice(today.id)).status).toBe("PENDING");
    expect((await invoice(later.id)).status).toBe("PENDING");
  });

  /**
   * Not an oversight, and the reason is worth keeping: `lateFee` lives on the
   * invoice, not on the institute, so there is nowhere to read a school's own
   * policy from. A figure here would be one this code invented and then charged
   * to a family. Marking a challan overdue is a fact about the calendar;
   * charging for it is a decision the schools have not been asked for.
   */
  it("charges nothing, because no school has told it what to charge", async () => {
    if (skip()) return;

    const past = await issue(schools.a, dayIn(-2));
    await sweepOverdueInvoices();

    const row = await invoice(past.id);
    expect(row.status).toBe("OVERDUE");
    expect(row.lateFee).toBe(0);
  });

  it("finds nothing left to do on a second pass", async () => {
    if (skip()) return;

    const past = await issue(schools.b, dayIn(-4));

    const first = await sweepOverdueInvoices();
    const second = await sweepOverdueInvoices();

    expect(first.updated).toBeGreaterThan(0);
    expect(second.updated).toBe(0);
    expect((await invoice(past.id)).lateFee).toBe(0);
  });

  /**
   * A bad timezone string or a row caught mid-migration should cost that school
   * its sweep, not every school theirs — the loop runs in institute order, so
   * one throw used to mean every school after it was skipped in silence.
   */
  it("lets one broken school cost only itself", async () => {
    if (skip()) return;

    const past = await issue(schools.a, dayIn(-6));
    await prismaRaw.institute.update({
      where: { id: schools.b.id },
      data: { timezone: "Not/AZone" },
    });

    try {
      const result = await sweepOverdueInvoices();

      expect((await invoice(past.id)).status).toBe("OVERDUE");
      expect(result.failed).toHaveLength(1);
      expect(result.failed[0].institute).toContain("Sweep b School");
    } finally {
      await prismaRaw.institute.update({
        where: { id: schools.b.id },
        data: { timezone: "Asia/Karachi" },
      });
    }
  });
});

describe("the platform-wide guard", () => {
  /**
   * The endpoint returns a 400 for this; the service throws. Both refuse,
   * because this writes to every unpaid invoice in one school and there is no
   * "all schools" value for that argument.
   */
  it("refuses to run without a school", async () => {
    if (skip()) return;

    await expect(markOverdueForInstitute({ instituteId: null })).rejects.toThrow(/instituteId/);
    await expect(markOverdueForInstitute({})).rejects.toThrow(/instituteId/);
  });

  it("does not reach into another school", async () => {
    if (skip()) return;

    const mine = await issue(schools.a, dayIn(-2));
    const theirs = await issue(schools.b, dayIn(-2));

    await markOverdueForInstitute({ instituteId: schools.a.id, timezone: "Asia/Karachi" });

    expect((await invoice(mine.id)).status).toBe("OVERDUE");
    expect((await invoice(theirs.id)).status).toBe("PENDING");
  });
});
