import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * One card, one arithmetic.
 *
 * A school combines subjects by marks. Islamiat out of 50 is half the paper
 * that Mathematics out of 100 is, so a child on 50/100 and 50/50 has 100 out
 * of 150 — 66.7%. Averaging the two percentages, 50% and 100%, says 75%.
 *
 * Both numbers were printed on the same result card. 75% stood in the
 * "Overall Average" box a parent reads first; `100 / 150 = 66.7%` stood in
 * the Total row below it; and the letter beside that row was the one for 75%,
 * so the card could award an A for a figure its own scale called a B. The
 * class position was ordered on the unweighted figure too, which is the
 * number a Pakistani school is least willing to be wrong about: a child who
 * did well in the small paper outranked one who did better across the year.
 *
 * The weight is `marksOutOf`, written on the enrolment by `recalcEnrollment`
 * beside `currentScore`. Weighting a percentage by the marks it was scored
 * out of returns the pooled figure exactly, so the two agree by construction
 * rather than by anyone remembering to keep them in step.
 *
 * Equal-sized papers were the case everyone tested with, and they hide this
 * completely — the weighted and unweighted answers are identical. So every
 * fixture here is deliberately lopsided.
 *
 * A throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "Weigh123Pass";

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
  patch: (u) => request(app).patch(u).set("Authorization", `Bearer ${t}`),
});

let sa, admin, instId, big, small;
/** `even` sits two equal papers; `lopsided` sits one big and one small. */
let lopsided, even, strongInSmall;
let seeded = true;

const card = async (id) => (await as(admin).get(`/api/students/${id}/report`)).body.data;

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `weigh.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Weigh School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `weigh.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: 50,
    adminName: "Weigh Admin",
    adminEmail,
    adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await login(adminEmail);

  const subject = async (name, code) =>
    (await as(admin).post("/api/subjects").send({ name, grade: "Grade 8", code })).body.data;
  big = await subject("Mathematics", `WB-${stamp}`);
  small = await subject("Islamiat", `WS-${stamp}`);

  const child = async (name, roll) =>
    (await as(admin).post("/api/students").send({ name, grade: "Grade 8", section: "A", rollNo: roll })).body.data;
  lopsided = await child("Lopsided Learner", `W-1-${stamp}`);
  even = await child("Even Learner", `W-2-${stamp}`);
  strongInSmall = await child("Small Paper Star", `W-3-${stamp}`);
  if (!big || !small || !lopsided || !even || !strongInSmall) { seeded = false; return; }

  const sit = async (student, subj, obtained, total) => {
    await as(admin).post("/api/subjects/enroll").send({ studentId: student.id, subjectId: subj.id });
    const r = await as(admin).post("/api/assessments").send({
      studentId: student.id, subjectId: subj.id,
      title: "Annual", type: "EXAM", obtained, total, takenOn: "2026-12-01",
    });
    if (r.status !== 201) seeded = false;
  };

  // 50/100 and 50/50 → 100 of 150 = 66.7%, where the mean of the two says 75%.
  await sit(lopsided, big, 50, 100);
  await sit(lopsided, small, 50, 50);

  // 70/100 and 35/50 → 105 of 150 = 70%, and the mean says 70% too. The one
  // child for whom both arithmetics agree, so a test that passes on them
  // alone proves nothing.
  await sit(even, big, 70, 100);
  await sit(even, small, 35, 50);

  // Carried by the small paper: 40/100 and 50/50 → 90 of 150 = 60%, while the
  // mean flatters them to 70% and would put them above the child on 66.7%.
  await sit(strongInSmall, big, 40, 100);
  await sit(strongInSmall, small, 50, 50);
}, 90_000);

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user.deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } }).catch(() => {});
});

const skip = () => requireSetup(seeded, "subjectweight");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

describe("the enrolment remembers how big its subject is", () => {
  it("stores what the marks were out of, beside the score", async () => {
    if (skip()) return;
    const rows = await prismaRaw.enrollment.findMany({
      where: { studentId: lopsided.id },
      select: { currentScore: true, marksObtained: true, marksOutOf: true },
      orderBy: { marksOutOf: "desc" },
    });
    expect(rows.map((r) => [r.currentScore, r.marksObtained, r.marksOutOf])).toEqual([
      [50, 50, 100],
      [100, 50, 50],
    ]);
  });
});

describe("a card with one big paper and one small one", () => {
  it("gives the same overall figure as the grand total printed under it", async () => {
    if (skip()) return;
    const c = await card(lopsided.id);
    expect(c.marks).toMatchObject({ obtained: 100, total: 150, percentage: 66.7 });
    expect(c.average).toBe(66.7);
  });

  it("does not report the mean of the two percentages", async () => {
    if (skip()) return;
    // The number this used to print, in the box a parent reads first.
    expect((await card(lopsided.id)).average).not.toBe(75);
  });

  it("awards the letter its own scale gives that figure", async () => {
    if (skip()) return;
    const c = await card(lopsided.id);
    // 66.7 is a B on the default bands; 75 would have been an A.
    expect(c.overallGrade).toBe("B");
  });

  it("says the same thing on the student list and the detail screen", async () => {
    if (skip()) return;
    const [list, detail] = await Promise.all([
      as(admin).get("/api/students?limit=100"),
      as(admin).get(`/api/students/${lopsided.id}`),
    ]);
    const row = (list.body.data ?? []).find((s) => s.id === lopsided.id);
    expect(row.average).toBe(66.7);
    expect(detail.body.data.average).toBe(66.7);
  });

  it("sends each subject's size to the portals, so they can agree too", async () => {
    if (skip()) return;
    const subjects = (await as(admin).get(`/api/students/${lopsided.id}`)).body.data.subjects;
    expect(subjects.map((s) => [s.name, s.marksOutOf]).sort()).toEqual([
      ["Islamiat", 50],
      ["Mathematics", 100],
    ]);
  });
});

describe("equal papers, where both arithmetics agree", () => {
  it("is unchanged — this is the case that hid the fault", async () => {
    if (skip()) return;
    const c = await card(even.id);
    expect(c.marks).toMatchObject({ obtained: 105, total: 150, percentage: 70 });
    expect(c.average).toBe(70);
  });
});

describe("the order of the class", () => {
  it("ranks by the marks, not by a mean that flatters the small paper", async () => {
    if (skip()) return;
    // Lopsided 100/150 = 66.7%, Small Paper Star 90/150 = 60%, Even 105/150 = 70%.
    // By the old mean: Even 70%, Small Paper Star 70%, Lopsided 75% — which put
    // the child with the fewest marks of the three at the top.
    const ranks = Object.fromEntries(
      await Promise.all(
        [["even", even], ["lopsided", lopsided], ["small", strongInSmall]].map(
          async ([k, s]) => [k, (await card(s.id)).rank]
        )
      )
    );
    expect(ranks).toEqual({ even: 1, lopsided: 2, small: 3 });
  });
});
