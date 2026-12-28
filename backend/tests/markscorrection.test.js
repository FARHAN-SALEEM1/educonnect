import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";
import { calendarDateIn } from "../src/utils/dates.js";

/**
 * Entering a mark twice is a correction, not a second mark.
 *
 * The mark-entry screen used to create a row every time it was used. A
 * teacher who typed 88, saw it should have been 92 and entered it again did
 * not correct anything: the child ended with both, and the average the result
 * card prints became 90. Tapping save twice on a slow line gave three rows and
 * 90.7. Nothing said so anywhere — not in the message, not on the card, which
 * simply listed the same paper over and over.
 *
 * This file pins the line that fixes it, and both sides of that line matter.
 * `tests/gradebookcolumns.test.js` pins the other half: a "quiz" in August and
 * a "quiz" in October are two different sittings and must both survive, which
 * is why the day is part of what makes a paper the same paper.
 *
 * The register at the end is here for the same reason: two people marking the
 * same child at the same moment is the other half of "two people at once", and
 * it used to come back 409 "That already exists" to a teacher whose tick had,
 * as far as they could see, simply failed.
 *
 * One throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "MarksSpec123";
const DAY = "2026-11-18"; // fixed, so none of this depends on when it runs

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
});

let sa, admin, instId, subjectId, termName, timeZone;
const students = [];
let seeded = true;

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `marks.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Marks School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `marks.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: 50,
    adminName: "Marks Admin",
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
  if (!admin) { seeded = false; return; }

  const subject = await as(admin)
    .post("/api/subjects")
    .send({ name: "Mathematics", grade: "Grade 7", code: `MKS${stamp % 10000}` });
  subjectId = subject.body.data?.id;

  for (const n of [1, 2, 3]) {
    const s = await as(admin).post("/api/students").send({
      name: `Marks Child ${n}`,
      grade: "Grade 7",
      section: "A",
      rollNo: `MKS-${n}-${stamp}`,
      subjectIds: subjectId ? [subjectId] : undefined,
    });
    if (s.body.data?.id) students.push(s.body.data.id);
  }

  const info = (await as(admin).get("/api/institutes/me/session")).body.data;
  timeZone = (await prismaRaw.institute.findUnique({
    where: { id: instId }, select: { timezone: true },
  }))?.timezone;
  const list = (await as(admin).get(`/api/institutes/me/sessions/${info.current.id}/terms`)).body.data;
  termName = (Array.isArray(list) ? list : list?.terms ?? [])[0]?.name;

  if (!subjectId || students.length !== 3 || !termName) seeded = false;
}, 90_000);

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

const skip = () => requireSetup(seeded, "markscorrection");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

/** One mark, the way the quick-entry screen sends it. */
const enter = (studentId, title, obtained, extra = {}) =>
  as(admin).post("/api/assessments").send({
    studentId, subjectId, term: termName,
    title, type: "TEST", obtained, total: 100, takenOn: DAY,
    ...extra,
  });

/** What is actually on file for one child, in the order it was written. */
const onFile = async (studentId, title) => {
  const rows = await prismaRaw.assessment.findMany({
    where: { enrollment: { studentId, subjectId }, title },
    select: { obtained: true, total: true, takenOn: true },
    orderBy: { createdAt: "asc" },
  });
  return rows;
};

const cardAverage = async (studentId) =>
  (await as(admin).get(`/api/students/${studentId}/report`)).body.data?.average;

describe("the same paper, entered again", () => {
  it("corrects the mark rather than adding a second", async () => {
    if (skip()) return;
    const child = students[0];

    expect((await enter(child, "Half Yearly", 88)).status).toBe(201);
    expect(await cardAverage(child)).toBe(88);

    const again = await enter(child, "Half Yearly", 92);
    expect(again.status).toBe(201);

    const rows = await onFile(child, "Half Yearly");
    expect(rows, "a correction must not leave two marks").toHaveLength(1);
    expect(rows[0].obtained).toBe(92);
    // The number that matters: before this, 88 and 92 averaged to 90 and the
    // teacher had no way to see why.
    expect(await cardAverage(child)).toBe(92);
  }, 40_000);

  it("says it replaced one, instead of saying 'recorded' twice", async () => {
    if (skip()) return;
    const child = students[0];
    const again = await enter(child, "Half Yearly", 77);
    expect(again.body.message).toMatch(/updated/i);
    expect(again.body.message).toMatch(/replaced/i);
  }, 30_000);

  it("holds when several people save at the same moment", async () => {
    if (skip()) return;
    const child = students[1];
    // Checking for the mark and then writing it is two statements; six
    // requests arriving together all looked before any had written, and the
    // child ended with two rows. The enrolment row is locked for the write now.
    const burst = await Promise.all(
      Array.from({ length: 6 }, () => enter(child, "Burst Paper", 70))
    );
    expect(burst.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(await onFile(child, "Burst Paper")).toHaveLength(1);
  }, 40_000);

  it("treats a differently titled paper as its own", async () => {
    if (skip()) return;
    const child = students[2];
    await enter(child, "Unit Test 1", 60);
    await enter(child, "Unit Test 2", 80);
    expect(await onFile(child, "Unit Test 1")).toHaveLength(1);
    expect(await onFile(child, "Unit Test 2")).toHaveLength(1);
    expect(await cardAverage(child)).toBe(70);
  }, 40_000);

  it("treats the same title of a different kind as its own", async () => {
    if (skip()) return;
    const child = students[2];
    const quiz = await as(admin).post("/api/assessments").send({
      studentId: child, subjectId, term: termName,
      title: "Unit Test 1", type: "QUIZ", obtained: 40, total: 100, takenOn: DAY,
    });
    expect(quiz.status).toBe(201);
    // A quiz and a test both called "Unit Test 1" are two papers; only the
    // same kind can replace the same kind.
    expect(await onFile(child, "Unit Test 1")).toHaveLength(2);
  }, 30_000);

  it("keeps a sitting on another day apart", async () => {
    if (skip()) return;
    const child = students[2];
    const later = await enter(child, "Unit Test 2", 95, { takenOn: "2026-11-25" });
    expect(later.status).toBe(201);
    // The same title a week later is a second sitting, which is the half
    // tests/gradebookcolumns.test.js exists to protect.
    expect(await onFile(child, "Unit Test 2")).toHaveLength(2);
  }, 30_000);

  it("matches on the day even when no date is sent, as the screen sends none", async () => {
    if (skip()) return;
    const child = students[1];
    const before = calendarDateIn(timeZone);
    const first = await as(admin).post("/api/assessments").send({
      studentId: child, subjectId, term: termName,
      title: "No Date Paper", type: "TEST", obtained: 50, total: 100,
    });
    const second = await as(admin).post("/api/assessments").send({
      studentId: child, subjectId, term: termName,
      title: "No Date Paper", type: "TEST", obtained: 65, total: 100,
    });
    const after = calendarDateIn(timeZone);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    // Skipped rather than failed if the school's own day turned over between
    // the two writes — on a new day they are, correctly, two sittings.
    if (before !== after) return;
    const rows = await onFile(child, "No Date Paper");
    expect(rows).toHaveLength(1);
    expect(rows[0].obtained).toBe(65);
  }, 40_000);
});

describe("a whole class's sheet, entered again", () => {
  const sheet = (obtained, title = "Term Paper") =>
    as(admin).post("/api/assessments/bulk").send({
      subjectId, title, type: "TEST", term: termName, total: 100, takenOn: DAY,
      results: students.map((id) => ({ studentId: id, obtained })),
    });

  it("corrects every child rather than doubling the register", async () => {
    if (skip()) return;
    const first = await sheet(60);
    expect(first.status).toBe(201);
    expect(first.body.data.recorded).toBe(3);

    const second = await sheet(75);
    expect(second.status).toBe(201);
    expect(second.body.data.updated).toBe(3);
    expect(second.body.data.recorded).toBe(0);

    for (const child of students) {
      expect(await onFile(child, "Term Paper"), child).toHaveLength(1);
      expect((await onFile(child, "Term Paper"))[0].obtained).toBe(75);
    }
  }, 60_000);

  it("reads as a sentence when nothing was new", async () => {
    if (skip()) return;
    const again = await sheet(80);
    // "recorded for 0 students, and updated for 3 others" is not a sentence,
    // and it was what this said.
    expect(again.body.message).not.toMatch(/0 students/);
    expect(again.body.message).toMatch(/updated for 3 students/);
  }, 40_000);

  it("holds when two sheets are sent at the same moment", async () => {
    if (skip()) return;
    const [a, b] = await Promise.all([sheet(90, "Race Paper"), sheet(90, "Race Paper")]);
    expect([a.status, b.status]).toEqual([201, 201]);
    for (const child of students) {
      expect(await onFile(child, "Race Paper"), child).toHaveLength(1);
    }
  }, 60_000);
});

describe("the same register, marked by two people at once", () => {
  it("accepts every one of them and keeps one row", async () => {
    if (skip()) return;
    const child = students[0];
    // `upsert` is a read then a write and (studentId, date) is unique, so two
    // registers marked together both found nothing and both tried to insert.
    // One won; the other was told "That already exists".
    const burst = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        as(admin).post("/api/attendance").send({
          studentId: child, date: DAY, status: i % 2 ? "PRESENT" : "ABSENT",
        })
      )
    );
    expect(burst.every((r) => r.status === 201), JSON.stringify(burst.map((r) => r.status)))
      .toBe(true);

    const rows = await prismaRaw.attendance.findMany({
      where: { studentId: child, date: new Date(`${DAY}T00:00:00.000Z`) },
      select: { status: true },
    });
    expect(rows).toHaveLength(1);
  }, 40_000);

  it("holds for a whole register sent twice over", async () => {
    if (skip()) return;
    const records = students.map((id) => ({ studentId: id, status: "PRESENT" }));
    const [a, b] = await Promise.all([
      as(admin).post("/api/attendance/bulk").send({ date: "2026-11-19", records }),
      as(admin).post("/api/attendance/bulk").send({ date: "2026-11-19", records }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const rows = await prismaRaw.attendance.findMany({
      where: { studentId: { in: students }, date: new Date("2026-11-19T00:00:00.000Z") },
      select: { id: true },
    });
    expect(rows).toHaveLength(students.length);
  }, 40_000);
});

/**
 * What the correction replaced.
 *
 * Making a correction overwrite the earlier mark is right — a child sat one
 * paper and has one result. It also makes this log the only surviving record
 * of the number that was there before, and "a parent at the counter saying it
 * said 85 last week" is the ordinary case a school has to answer.
 *
 * The PATCH route has recorded both ends for a long time. These two paths —
 * the one a teacher uses from the student screen, and the class sheet — did
 * not, because until corrections overwrote there was still a second row to
 * point at.
 */
describe("the record a school has to argue from", () => {
  /**
   * `audit()` is fire-and-forget on purpose — a logging problem must not fail
   * the request it is describing — so the row lands a moment after the
   * response does. Reading immediately picked up the previous test's entry
   * and compared it happily, which is a green tick for the wrong row.
   */
  const waitForAudit = async (where, match = () => true) => {
    for (let tries = 0; tries < 40; tries += 1) {
      const row = await prismaRaw.auditLog.findFirst({
        where: { instituteId: instId, ...where },
        orderBy: { createdAt: "desc" },
        select: { meta: true, entityId: true, createdAt: true },
      });
      if (row && match(row)) return row;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  };

  it("says what a single corrected mark used to be", async () => {
    if (skip()) return;
    const child = students[0];
    const put = async (obtained) =>
      as(admin).post("/api/assessments").send({
        studentId: child, subjectId, title: "Audit Paper", type: "TEST",
        obtained, total: 100, term: termName, takenOn: DAY,
      });

    const made = await put(85);
    const first = await waitForAudit({ action: "assessment.create", entityId: made.body.data.id });
    // Nothing was replaced, so there is nothing to say about a previous mark.
    expect(first, "no audit row was written for the first mark").not.toBeNull();
    expect(first.meta).toBeNull();

    const redone = await put(60);
    const corrected = await waitForAudit({ action: "assessment.update", entityId: redone.body.data.id });
    expect(corrected, "no audit row was written for the correction").not.toBeNull();
    expect(corrected.meta).toMatchObject({
      from: { obtained: 85, total: 100 },
      to: { obtained: 60, total: 100 },
      title: "Audit Paper",
    });
  });

  it("says what each mark on a re-entered class sheet used to be", async () => {
    if (skip()) return;
    const sheet = (obtained) =>
      as(admin).post("/api/assessments/bulk").send({
        subjectId, title: "Audit Sheet", type: "EXAM", term: termName,
        total: 50, takenOn: DAY,
        results: students.slice(0, 2).map((id) => ({ studentId: id, obtained })),
      });

    await sheet(30);
    const fresh = await waitForAudit(
      { action: "assessment.bulk_create" },
      (r) => r.meta?.title === "Audit Sheet" && r.meta?.recorded === 2
    );
    expect(fresh, "no audit row was written for the first sheet").not.toBeNull();
    // A sheet that replaced nothing carries no list of replacements.
    expect(fresh.meta.replaced).toBeUndefined();

    await sheet(44);
    const again = await waitForAudit(
      { action: "assessment.bulk_create" },
      (r) => r.meta?.title === "Audit Sheet" && r.meta?.updated === 2
    );
    expect(again, "no audit row was written for the re-entered sheet").not.toBeNull();
    expect(again.meta.replaced).toHaveLength(2);
    for (const change of again.meta.replaced) {
      expect(change).toMatchObject({ from: { obtained: 30, total: 50 }, to: { obtained: 44, total: 50 } });
      expect(change.enrollmentId).toEqual(expect.any(String));
    }
  });
});
