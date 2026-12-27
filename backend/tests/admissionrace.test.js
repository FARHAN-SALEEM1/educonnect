import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * Two clerks at two desks, admitting at the same moment.
 *
 * Two separate faults lived here, and the first was hiding the second.
 *
 * Every code in this product (STU001, TCH001, PAR001) is issued by reading
 * the highest one so far and adding one. Nothing holds the series between
 * those steps, so six admissions arriving together all read the same highest
 * and all asked for the same next code. One won. The other five were refused
 * with "That code is already in use" — about a code the admin never typed and
 * cannot change. On a busy admission morning that is a dead end with no
 * instruction in it.
 *
 * Underneath it, the seat cap did the same thing and worse. Counting the
 * students and taking a seat were two steps, so all six counted the same
 * eleven, all saw room, and all took it: a school capped at twelve finished
 * with fourteen, and the next admission was refused with "14 of 12 seats
 * used" — a sentence that states its own contradiction. That one only became
 * visible once the code clash stopped masking it, which is the reason both
 * live in one file.
 *
 * One throwaway school, capped deliberately low, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "AdmitSpec123";
const CAP = 12;

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
});

let sa, admin, instId;
let seeded = true;

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `admit.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Admit School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `admit.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: CAP,
    adminName: "Admit Admin",
    adminEmail,
    adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }

  await request(app)
    .patch(`/api/institutes/${instId}/status`)
    .set("Authorization", `Bearer ${sa}`)
    .send({ status: "ACTIVE" });
  admin = await login(adminEmail);
  if (!admin) seeded = false;
}, 90_000);

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

const skip = () => requireSetup(seeded, "admissionrace");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

const admit = (tag) =>
  as(admin).post("/api/students").send({
    name: `Child ${tag}`,
    grade: "Grade 2",
    section: "A",
    rollNo: `AD-${stamp}-${tag}`,
  });

const liveStudents = () =>
  prismaRaw.student.count({ where: { instituteId: instId, deletedAt: null } });

describe("codes issued at the same moment", () => {
  it("gives six admissions six different codes", async () => {
    if (skip()) return;
    const six = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => admit(`s${n}`)));

    expect(six.every((r) => r.status === 201), six.map((r) => r.status).join(",")).toBe(true);
    const codes = six.map((r) => r.body.data.code);
    expect(new Set(codes).size).toBe(6);
    // And nobody is told their code is taken — they never chose one.
    expect(six.some((r) => /code is already in use/i.test(r.body.message ?? ""))).toBe(false);
  }, 60_000);

  it("gives six teachers six different codes", async () => {
    if (skip()) return;
    const six = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) =>
        as(admin).post("/api/teachers").send({
          name: `Teacher ${n}`,
          email: `admit.t${n}.${stamp}@test.edu`,
          password: PASSWORD,
          subjects: ["Mathematics"],
        })
      )
    );
    expect(six.every((r) => r.status === 201), six.map((r) => r.status).join(",")).toBe(true);
    expect(new Set(six.map((r) => r.body.data.code)).size).toBe(6);
  }, 60_000);

  it("gives six parents six different codes", async () => {
    if (skip()) return;
    const six = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) =>
        as(admin).post("/api/parents").send({
          name: `Parent ${n}`,
          email: `admit.p${n}.${stamp}@test.edu`,
          phone: `030012345${String(n).padStart(2, "0")}`,
          relation: "Father",
        })
      )
    );
    expect(six.every((r) => r.status === 201), six.map((r) => r.status).join(",")).toBe(true);
    expect(new Set(six.map((r) => r.body.data.code)).size).toBe(6);
  }, 60_000);

  it("still refuses a roll number the admin really did type twice", async () => {
    if (skip()) return;
    // The retry is for the code this product issues, and must not swallow a
    // genuine clash on something the admin chose.
    const taken = (await as(admin).get("/api/students?limit=1")).body.data[0];
    const again = await as(admin).post("/api/students").send({
      name: "Duplicate Roll",
      grade: "Grade 2",
      section: "A",
      rollNo: taken.rollNo,
    });
    expect(again.status).toBe(409);
    expect(again.body.message).not.toMatch(/code is already in use/i);
  }, 40_000);
});

describe("the seat cap", () => {
  it("holds when more admissions arrive at once than there are seats", async () => {
    if (skip()) return;
    const before = await liveStudents();
    const free = CAP - before;
    expect(free, "fixture drift — this test needs the school near its cap").toBeGreaterThan(0);

    // Twice as many as will fit, all at once.
    const rush = await Promise.all(
      Array.from({ length: free + 6 }, (_, i) => admit(`rush${i}`))
    );
    const taken = rush.filter((r) => r.status === 201).length;

    expect(taken).toBe(free);
    expect(await liveStudents()).toBe(CAP);

    const refused = rush.find((r) => r.status !== 201);
    expect(refused.status).toBe(400);
    // The message must not state its own contradiction, as "14 of 12" did.
    expect(refused.body.message).toMatch(new RegExp(`${CAP} of ${CAP} seats used`));
  }, 90_000);

  it("refuses the next one too, and says what to do about it", async () => {
    if (skip()) return;
    const over = await admit("over");
    expect(over.status).toBe(400);
    expect(over.body.message).toMatch(/Upgrade the plan or raise the limit/i);
    expect(await liveStudents()).toBe(CAP);
  }, 40_000);
});
