import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * A class list is a register, and a register has an order.
 *
 * `myClasses` builds each class's students from `subject.enrollments`, and
 * that query carried no `orderBy` at all — so Postgres returned the rows
 * however they happened to sit on disk. On the seeded school that put two
 * children of one Grade 10 class twenty-five places from where their roll
 * numbers belong: the third child on the register came back twenty-eighth.
 *
 * It matters because this payload is what the mobile app's Grade Entry
 * screen types marks into. A teacher working down a printed class list
 * against a screen in a different order writes a mark against the wrong
 * name, and nobody catches it until a report card is printed.
 *
 * The rows are created here deliberately out of roll order, so a missing
 * `orderBy` cannot pass by luck.
 *
 * A throwaway school, erased through the application's own lifecycle.
 */

let sa, admin, instId, teacherToken, seeded = true;
const made = [];
const stamp = Date.now();
const PASSWORD = "RosterOrder!2026";

/** Deliberately not in roll order: the API has to do the sorting. */
const ROLLS = ["R5", "R1", "R4", "R2", "R3"];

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

beforeAll(async () => {
  sa = await tokenFor("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `roster.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Roster School ${stamp}`, city: "Lahore", phone: "03001234567",
    email: `roster.school.${stamp}@test.edu`, planId: "growth", studentLimit: 50,
    adminName: "Roster Admin", adminEmail, adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  made.push(instId);
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await tokenFor(adminEmail, PASSWORD);
  if (!admin) { seeded = false; return; }

  const teacherEmail = `roster.teacher.${stamp}@test.edu`;
  const teacherId = (await as(admin).post("/api/teachers").send({
    name: "Roster Teacher", email: teacherEmail, password: PASSWORD,
  })).body.data?.id;

  const subjectId = (await as(admin).post("/api/subjects").send({
    name: "Mathematics", grade: "Grade 10", code: `RO-${stamp}`, teacherId,
  })).body.data?.id;
  if (!teacherId || !subjectId) { seeded = false; return; }

  for (const suffix of ROLLS) {
    const studentId = (await as(admin).post("/api/students").send({
      name: `Child ${suffix}`, grade: "Grade 10", section: "A",
      rollNo: `${stamp}-${suffix}`,
    })).body.data?.id;
    if (!studentId) { seeded = false; return; }
    await as(admin).post("/api/subjects/enroll").send({ studentId, subjectId });
  }

  teacherToken = await tokenFor(teacherEmail, PASSWORD);
  if (!teacherToken) seeded = false;
});

afterAll(async () => {
  for (const id of made) await purgeSchool(id);
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

it("built its fixtures", () => {
  expect(seeded, "throwaway school, teacher, subject and five enrolled children").toBe(true);
});

it("hands the teacher their class in roll order, whatever order it was filled in", async () => {
  if (!seeded) return;

  const res = await as(teacherToken).get("/api/teachers/me/classes");
  expect(res.status).toBe(200);

  const classes = res.body.data?.classes ?? res.body.data ?? [];
  const mine = classes.find((c) => c.subject === "Mathematics");
  expect(mine, "the class the teacher was given").toBeTruthy();

  const rolls = (mine.students ?? []).map((s) => s.rollNo);
  expect(rolls, "every enrolled child is there").toHaveLength(ROLLS.length);
  expect(rolls, "and in the order a register is read").toEqual([...rolls].sort());
  expect(rolls[0]).toBe(`${stamp}-R1`);
  expect(rolls[rolls.length - 1]).toBe(`${stamp}-R5`);
});
