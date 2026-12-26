import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * The rule engine behind the parent portal's "AI Insights" tab.
 *
 * Six rules, written in plain language, shown to a family about their own
 * child — and until this file, nothing tested any of them.
 *
 * What that cost: the weak-subject rule compared against a hard-coded 60 and
 * told the parent the score was "below the 60% pass benchmark". The pass mark
 * is the school's own and defaults to 33, the figure most Pakistani boards
 * use, so the result card for the very same subject printed "Pass". A family
 * reading both screens was told their child had and had not passed. The rule
 * is now two rules — failing the school's mark, and passing but weak — and
 * these tests hold the two screens to the same answer.
 *
 * A throwaway school, erased through the application's own lifecycle.
 */

let sa, admin, instId, seeded = true;
let student, maths, urdu, science;
const made = [];
const stamp = Date.now();
const PASSWORD = "InsightSpec!2026";

const tokenFor = async (email, password) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
  patch: (u) => request(app).patch(u).set("Authorization", `Bearer ${t}`),
  delete: (u) => request(app).delete(u).set("Authorization", `Bearer ${t}`),
});

const purgeSchool = async (id) => {
  const removed = await as(sa).delete(`/api/institutes/${id}`);
  const purged = removed.status === 200 ? await as(sa).delete(`/api/institutes/${id}/purge`) : null;
  if (purged?.status !== 200) await prismaRaw.institute.delete({ where: { id } }).catch(() => {});
};

/** Regenerate and return this student's insights, newest policy applied. */
const insights = async () =>
  (await as(admin).post(`/api/students/${student}/insights`)).body.data ?? [];

const about = (list, subject) => list.filter((i) => i.message.includes(subject));
const setPassMark = (n) =>
  as(admin).patch("/api/institutes/me/grading").send({ passingPercentage: n });

beforeAll(async () => {
  sa = await tokenFor("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `insight.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Insight School ${stamp}`, city: "Lahore", phone: "03001234567",
    email: `insight.school.${stamp}@test.edu`, planId: "growth", studentLimit: 50,
    adminName: "Insight Admin", adminEmail, adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  made.push(instId);
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await tokenFor(adminEmail, PASSWORD);
  if (!admin) { seeded = false; return; }

  student = (await as(admin).post("/api/students").send({
    name: "Insight Child", grade: "Grade 8", section: "A", rollNo: `IN-${stamp}`,
  })).body.data?.id;

  const subject = async (name, code) =>
    (await as(admin).post("/api/subjects").send({ name, grade: "Grade 8", code })).body.data?.id;
  maths = await subject("Mathematics", `IM-${stamp}`);
  urdu = await subject("Urdu", `IU-${stamp}`);
  science = await subject("General Science", `IS-${stamp}`);
  if (!student || !maths || !urdu || !science) { seeded = false; return; }

  for (const sub of [maths, urdu, science]) {
    await as(admin).post("/api/subjects/enroll").send({ studentId: student, subjectId: sub });
  }

  /**
   * Three marks chosen to sit either side of the two thresholds that matter:
   * 47% passes the default 33 but is well under 60, 28% fails it outright,
   * and 94% is a standout. One student exercises every band.
   */
  const mark = (subjectId, obtained) =>
    as(admin).post("/api/assessments").send({
      studentId: student, subjectId, title: "Annual",
      type: "EXAM", obtained, total: 100, takenOn: "2026-05-20",
    });
  await mark(maths, 47);
  await mark(urdu, 28);
  await mark(science, 94);
});

afterAll(async () => {
  for (const id of made) await purgeSchool(id);
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

const skip = () => requireSetup(seeded, "insights");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

describe("what the engine calls failing", () => {
  /**
   * The regression this file exists for.
   *
   * 47% is a pass at the default mark of 33. The portal may say the subject
   * is weak; it may not say the child is below the pass mark, because the
   * result card beside it says Pass.
   */
  it("calls a passing mark a pass, however low", async () => {
    if (skip()) return;
    const [note] = about(await insights(), "Mathematics").filter((i) =>
      i.message.includes("47%")
    );
    expect(note, "nothing said about a 47% subject").toBeTruthy();
    expect(note.message).toContain("That is a pass");
    expect(note.message).not.toContain("pass benchmark");
    expect(note.message).not.toContain("below the school");
  });

  it("agrees with the result card about the same subject", async () => {
    if (skip()) return;
    const card = (await as(admin).get(`/api/students/${student}/report`)).body.data;
    const row = card.subjects.find((s) => s.name === "Mathematics");
    expect(row.passed, "the card passes a 47% subject at a 33% pass mark").toBe(true);

    const note = about(await insights(), "Mathematics").find((i) => i.message.includes("47%"));
    // Both screens, one verdict.
    expect(note.message).toContain("That is a pass");
  });

  it("names the school's own pass mark when a subject really is failed", async () => {
    if (skip()) return;
    const note = about(await insights(), "Urdu").find((i) => i.message.includes("28%"));
    expect(note, "nothing said about a failed subject").toBeTruthy();
    expect(note.message).toContain("33% pass mark");
    expect(note.message).toContain("being failed");
  });

  /**
   * A school that raises its pass mark to 50 has just failed the 47% child.
   * The engine reads the policy per school, so the same marks must change
   * verdict without anything else being touched.
   */
  it("follows a school that moves its pass mark", async () => {
    if (skip()) return;
    const moved = await setPassMark(50);
    expect(moved.status).toBe(200);
    try {
      const note = about(await insights(), "Mathematics").find((i) => i.message.includes("47%"));
      expect(note.message).toContain("50% pass mark");
      expect(note.message).toContain("being failed");
      expect(note.message).not.toContain("That is a pass");

      const card = (await as(admin).get(`/api/students/${student}/report`)).body.data;
      expect(card.subjects.find((s) => s.name === "Mathematics").passed).toBe(false);
    } finally {
      await setPassMark(33);
    }
  });
});

describe("the rest of the rules still fire", () => {
  it("praises a standout subject without warning about it", async () => {
    if (skip()) return;
    const notes = about(await insights(), "General Science");
    expect(notes.some((i) => i.type === "STRENGTH")).toBe(true);
    expect(notes.some((i) => i.message.includes("pass mark"))).toBe(false);
  });

  it("projects a next-term score for every marked subject", async () => {
    if (skip()) return;
    const projected = (await insights()).filter((i) => i.message.includes("Projected next-term"));
    expect(projected.length).toBe(3);
  });

  it("says nothing at all about an unmarked subject", async () => {
    if (skip()) return;
    const quiet = (await as(admin).post("/api/subjects").send({
      name: "Islamiat", grade: "Grade 8", code: `IQ-${stamp}`,
    })).body.data?.id;
    await as(admin).post("/api/subjects/enroll").send({ studentId: student, subjectId: quiet });
    expect(about(await insights(), "Islamiat").length).toBe(0);
  });
});

describe("who may ask for them", () => {
  /**
   * The parent portal refreshes a child's insights itself when it finds marks
   * but no advice — the table is written only by this endpoint, so without
   * that call an empty tab reads as a clean bill of health. That self-heal is
   * made from the parent's own session, so a parent must be allowed to run it.
   */
  it("lets a parent refresh their own child", async () => {
    if (skip()) return;
    const parentEmail = `insight.parent.${stamp}@test.edu`;
    const created = await as(admin).post("/api/parents").send({
      name: "Insight Parent", email: parentEmail, phone: "03009999999",
      password: PASSWORD, studentIds: [student],
    });
    if (created.status !== 201 && created.status !== 200) return;

    const parent = await tokenFor(parentEmail, PASSWORD);
    expect(parent, "the guardian could not sign in").toBeTruthy();
    const refreshed = await as(parent).post(`/api/students/${student}/insights`);
    expect(refreshed.status).toBe(200);
    expect(Array.isArray(refreshed.body.data)).toBe(true);
  });
});
