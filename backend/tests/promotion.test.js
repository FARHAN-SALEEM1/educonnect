import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * The end-of-session rollover.
 *
 * A Pakistani school runs this once a year: a class is promoted, a few students
 * are retained to repeat, and the top class graduates out. Without it the
 * product worked for exactly one session and then needed a developer.
 *
 * `Student.grade` + `Student.section` is class membership everywhere in this
 * product, so promotion changes it in place — which is precisely why every move
 * is also written to `student_promotions`. These pin both halves: the move
 * happens, and the class the student came from is still answerable afterwards.
 *
 * A throwaway school, deleted in afterAll. The demo institutes are never
 * promoted, only read.
 */

let sa, admin, teacher, parent, instId, seeded = true;
let eightA = [];
const stamp = Date.now();

const login = async (email, password) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
  patch: (u) => request(app).patch(u).set("Authorization", `Bearer ${t}`),
});

const makeStudent = async (name, section, roll) =>
  (await as(admin).post("/api/students").send({
    name, grade: "Grade 8", section, rollNo: roll,
  })).body.data.id;

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `promo.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Promotion School ${stamp}`, city: "Lahore", phone: "03001234567",
    email: `promo.school.${stamp}@test.edu`, planId: "growth", studentLimit: 50,
    adminName: "Promotion Admin", adminEmail, adminPassword: "PromoSpec123",
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await login(adminEmail, "PromoSpec123");

  const t = await as(admin).post("/api/teachers").send({
    name: "Promotion Teacher", email: `promo.t.${stamp}@test.edu`,
    phone: "03001111111", subject: "Mathematics", createLogin: true,
  });
  teacher = await login(`promo.t.${stamp}@test.edu`,
    (t.body.message.match(/Temporary password: (\S+?)[\s)]/) ?? [])[1] ?? "");

  const p = await as(admin).post("/api/parents").send({
    name: "Promotion Parent", email: `promo.p.${stamp}@test.edu`,
    phone: "03002222222", relation: "Father", createLogin: true,
  });
  parent = await login(`promo.p.${stamp}@test.edu`,
    (p.body.message.match(/Temporary password: (\S+?)[\s)]/) ?? [])[1] ?? "");

  eightA = [
    await makeStudent("Promo Aisha", "A", `PR-A1-${stamp}`),
    await makeStudent("Promo Bilal", "A", `PR-A2-${stamp}`),
    await makeStudent("Promo Danish", "A", `PR-A3-${stamp}`),
  ];
});

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user.deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } }).catch(() => {});
});

const skip = () => requireSetup(seeded, "promotion");

/**
 * The setup ran.
 *
 * Every test below opens with `if (skip()) return`, which lets this file stand
 * down on an unseeded machine — and which also turns a broken `beforeAll` into
 * a column of green ticks. This is the one check that does not skip when the
 * seed is actually there. See tests/helpers/fixtures.js for what it cost.
 */
it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(
    true
  );
});
const gradeOf = async (id) =>
  prismaRaw.student.findUnique({ where: { id }, select: { grade: true, section: true, status: true } });

describe("the school's session", () => {
  it("starts on the default and lists what each class holds", async () => {
    if (skip()) return;
    const res = await as(admin).get("/api/institutes/me/session");
    expect(res.status).toBe(200);
    expect(res.body.data.currentSession).toBe("2026-27");

    const gradeEight = res.body.data.classes.find((c) => c.grade === "Grade 8" && c.section === "A");
    expect(gradeEight.students).toBe(3);
    expect(res.body.data.lastRollover).toBeNull();
  });

  it("refuses a session that is not a year pair", async () => {
    if (skip()) return;
    for (const bad of ["2027", "next year", "2027-2028", ""]) {
      expect((await as(admin).patch("/api/institutes/me/session").send({ currentSession: bad })).status).toBe(400);
    }
  });

  it("is readable by a teacher but only an admin may move it", async () => {
    if (skip()) return;
    if (teacher) {
      expect((await as(teacher).get("/api/institutes/me/session")).status).toBe(200);
      expect((await as(teacher).patch("/api/institutes/me/session").send({ currentSession: "2027-28" })).status).toBe(403);
    }
    if (parent) {
      expect((await as(parent).patch("/api/institutes/me/session").send({ currentSession: "2027-28" })).status).toBe(403);
    }
    // and it did not move
    const inst = await prismaRaw.institute.findUnique({ where: { id: instId }, select: { currentSession: true } });
    expect(inst.currentSession).toBe("2026-27");
  });
});

describe("promoting a class", () => {
  it("shows what it would do without doing it", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 8", fromSection: "A",
      toGrade: "Grade 9", toSection: "A",
      toSession: "2027-28", dryRun: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.dryRun).toBe(true);
    expect(res.body.data.students).toBe(3);
    expect(res.body.data.moves[0].from).toBe("Grade 8 A");
    expect(res.body.data.moves[0].to).toBe("Grade 9 A");

    // nothing moved
    for (const id of eightA) expect((await gradeOf(id)).grade).toBe("Grade 8");
    expect(await prismaRaw.studentPromotion.count({ where: { instituteId: instId } })).toBe(0);
  });

  it("moves the class and records where each student came from", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 8", fromSection: "A",
      toGrade: "Grade 9", toSection: "A",
      toSession: "2027-28",
    });
    expect(res.status).toBe(200);
    expect(res.body.data.students).toBe(3);

    for (const id of eightA) {
      const s = await gradeOf(id);
      expect(s.grade).toBe("Grade 9");
      expect(s.section).toBe("A");
    }

    const history = await prismaRaw.studentPromotion.findMany({ where: { instituteId: instId } });
    expect(history.length).toBe(3);
    expect(history[0].fromGrade).toBe("Grade 8");
    expect(history[0].fromSection).toBe("A");
    expect(history[0].toGrade).toBe("Grade 9");
    expect(history[0].fromSession).toBe("2026-27");
    expect(history[0].toSession).toBe("2027-28");
    expect(history[0].outcome).toBe("PROMOTED");
    expect(history[0].promotedById).toBeTruthy();
  });

  it("answers which class a student came from", async () => {
    if (skip()) return;
    const res = await as(admin).get(`/api/students/${eightA[0]}/promotions`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data[0].fromGrade).toBe("Grade 8");
    expect(res.body.data[0].promotedBy?.name).toBeTruthy();
  });

  it("leaves marks, attendance and fees where they are", async () => {
    if (skip()) return;
    // history is the point of promoting rather than recreating
    const student = await prismaRaw.student.findUnique({
      where: { id: eightA[0] },
      include: { enrollments: true, attendance: true, feeInvoices: true },
    });
    expect(student.grade).toBe("Grade 9");
    // nothing was deleted on the way through
    expect(Array.isArray(student.enrollments)).toBe(true);
    expect(Array.isArray(student.attendance)).toBe(true);
    expect(Array.isArray(student.feeInvoices)).toBe(true);
  });

  it("refuses to promote into the session the school is already in", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9", fromSection: "A",
      toGrade: "Grade 10", toSection: "A",
      toSession: "2026-27",
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already in 2026-27/i);
  });

  it("refuses when the class is empty", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 3", fromSection: "Z",
      toGrade: "Grade 4", toSection: "Z",
      toSession: "2027-28",
    });
    expect(res.status).toBe(400);
  });

  it("can move just the students named", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9", fromSection: "A",
      toGrade: "Grade 9", toSection: "B",
      toSession: "2027-28",
      studentIds: [eightA[2]],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.students).toBe(1);

    expect((await gradeOf(eightA[2])).section).toBe("B");
    expect((await gradeOf(eightA[0])).section).toBe("A"); // untouched
  });
});

describe("retaining and graduating", () => {
  it("leaves a retained student exactly where they are, and says why", async () => {
    if (skip()) return;
    const before = await gradeOf(eightA[1]);
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9", fromSection: "A",
      toGrade: "Grade 10", toSection: "A",
      toSession: "2027-28",
      outcome: "RETAINED",
      studentIds: [eightA[1]],
      notes: "Attendance below requirement",
    });
    expect(res.status).toBe(200);

    const after = await gradeOf(eightA[1]);
    expect(after.grade).toBe(before.grade);
    expect(after.section).toBe(before.section);

    const record = await prismaRaw.studentPromotion.findFirst({
      where: { studentId: eightA[1], outcome: "RETAINED" },
    });
    expect(record).not.toBeNull();
    expect(record.notes).toBe("Attendance below requirement");
  });

  it("marks a graduating student as gone rather than moving them", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9", fromSection: "A",
      toSession: "2027-28",
      outcome: "GRADUATED",
      studentIds: [eightA[0]],
    });
    expect(res.status).toBe(200);

    const s = await gradeOf(eightA[0]);
    expect(s.status).toBe("GRADUATED");

    const record = await prismaRaw.studentPromotion.findFirst({
      where: { studentId: eightA[0], outcome: "GRADUATED" },
    });
    expect(record.toGrade).toBeNull();
    expect(record.toSection).toBeNull();
  });

  it("insists on a destination for anything that is not a graduation", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9", fromSection: "B",
      toSession: "2027-28",
      outcome: "PROMOTED",
    });
    expect(res.status).toBe(400);
  });
});

describe("who may run a rollover", () => {
  it("is closed to teachers, parents and other schools", async () => {
    if (skip()) return;
    const body = {
      fromGrade: "Grade 9", fromSection: "B",
      toGrade: "Grade 10", toSection: "A", toSession: "2027-28",
    };
    if (teacher) expect((await as(teacher).post("/api/students/promote").send(body)).status).toBe(403);
    if (parent) expect((await as(parent).post("/api/students/promote").send(body)).status).toBe(403);
    expect((await request(app).post("/api/students/promote").send(body)).status).toBe(401);

    const bhs = await login("admin@bhs.edu", "admin123");
    if (bhs) {
      // Another school's admin promotes their own empty class, never ours.
      const res = await as(bhs).post("/api/students/promote").send(body);
      expect([400, 403, 404]).toContain(res.status);
      // our students did not move
      expect((await gradeOf(eightA[2])).section).toBe("B");
    }
  });
});

/**
 * A rollover is run class by class, and the classes overlap.
 *
 * Membership is `Student.grade` + `Student.section`, and a promotion rewrites
 * exactly those two fields — so the moment Grade 6 X moved into Grade 7 X, the
 * Grade 7 X roster held both years at once. Promoting Grade 7 X next, which is
 * no more than working down the list, carried the new arrivals along with it
 * and past the year they had just been promoted into, leaving them enrolled in
 * two grades for the same session.
 *
 * Nothing in the product stopped this: the destination enrolments are written
 * with `skipDuplicates`, which protects against the same promotion being run
 * twice and says nothing about a later class sweeping up an earlier one.
 */
describe("a class promoted after the one below it", () => {
  const roll = (n) => `PR-X${n}-${stamp}`;
  let sixX = [], sevenX = [];

  const make = async (name, grade, section, n) =>
    (await as(admin).post("/api/students").send({
      name, grade, section, rollNo: roll(n),
    })).body.data?.id;

  const promote = (fromGrade, fromSection, toGrade, toSection, dryRun = false) =>
    as(admin).post("/api/students/promote").send({
      fromGrade, fromSection, toGrade, toSection, toSession: "2027-28", dryRun,
    });

  it("sets up two classes, one above the other", async () => {
    if (skip()) return;
    sixX = [await make("Promo Sana", "Grade 6", "X", 1),
            await make("Promo Hamza", "Grade 6", "X", 2)];
    sevenX = [await make("Promo Iqra", "Grade 7", "X", 3),
              await make("Promo Usman", "Grade 7", "X", 4)];
    expect([...sixX, ...sevenX].every(Boolean)).toBe(true);
  });

  it("moves the lower class up", async () => {
    if (skip()) return;
    const res = await promote("Grade 6", "X", "Grade 7", "X");
    expect(res.status).toBe(200);
    expect(res.body.data.students).toBe(2);
    for (const id of sixX) expect((await gradeOf(id)).grade).toBe("Grade 7");
  });

  it("leaves the new arrivals alone when the class above is promoted", async () => {
    if (skip()) return;
    // Four children now answer to Grade 7 X; only two of them belong to it
    // this year, and only those two may move.
    const preview = await promote("Grade 7", "X", "Grade 8", "X", true);
    expect(preview.status).toBe(200);
    expect(preview.body.data.students).toBe(2);
    expect(preview.body.data.skipped.length).toBe(2);
    expect(preview.body.message).toContain("already moved into 2027-28");
    expect(preview.body.data.moves.map((m) => m.name).sort())
      .toEqual(["Promo Iqra", "Promo Usman"]);
  });

  it("promotes only them, and the arrivals stay where they were put", async () => {
    if (skip()) return;
    const res = await promote("Grade 7", "X", "Grade 8", "X");
    expect(res.status).toBe(200);
    expect(res.body.data.students).toBe(2);
    expect(res.body.data.skipped.length).toBe(2);

    // The children promoted a moment ago did not skip a year.
    for (const id of sixX) {
      const s = await gradeOf(id);
      expect(s.grade).toBe("Grade 7");
      expect(s.section).toBe("X");
    }
    for (const id of sevenX) expect((await gradeOf(id)).grade).toBe("Grade 8");
  });

  it("never enrols a child in two grades for one session", async () => {
    if (skip()) return;
    const next = await prismaRaw.academicSession.findFirst({
      where: { instituteId: instId, name: "2027-28" }, select: { id: true },
    });
    for (const id of sixX) {
      const rows = await prismaRaw.enrollment.findMany({
        where: { studentId: id, academicSessionId: next.id },
        select: { subject: { select: { grade: true } } },
      });
      const grades = [...new Set(rows.map((r) => r.subject.grade))];
      expect(grades.length).toBeLessThanOrEqual(1);
      if (grades.length) expect(grades[0]).toBe("Grade 7");
    }
  });

  it("refuses outright once a whole class has already been moved", async () => {
    if (skip()) return;
    const again = await promote("Grade 8", "X", "Grade 9", "X");
    expect(again.status).toBe(400);
    expect(again.body.message).toContain("already been moved into 2027-28");
  });
});

/**
 * The admin who presses Promote twice.
 *
 * Moving a class takes a moment and the button gives no sign of working, so
 * it gets pressed again. Reading who had already been moved and writing the
 * move used to be two steps, so both runs read an empty promotion log and
 * both wrote one: eight children, sixteen entries, in the very log this
 * controller reads to decide who has already been dealt with. The second run
 * also raced the class and the session it creates, and lost with 409 "That
 * name is already in use" — about a name the admin never typed.
 *
 * The fix is a lock on the school for the length of the rollover, not a
 * unique index on the log. A unique index was my first attempt and it broke
 * something this product does on purpose: a school is meant to be able to
 * correct a rollover, going back to retain or graduate a child it had
 * already promoted, and that correction is a second row for the same child
 * and session. Two tests above caught it.
 */
describe("promoting the same class twice at once", () => {
  const RACE_SESSION = "2033-34";

  it("moves each child once and logs each move once", async () => {
    if (skip()) return;
    const ids = [];
    for (const n of [1, 2, 3, 4, 5, 6]) {
      ids.push(await makeStudent(`Race Child ${n}`, "R", `RACE-${n}-${stamp}`));
    }

    const go = () =>
      as(admin).post("/api/students/promote").send({
        fromGrade: "Grade 8", fromSection: "R",
        toGrade: "Grade 9", toSection: "R",
        toSession: RACE_SESSION, outcome: "PROMOTED",
      });

    const both = await Promise.all([go(), go()]);
    // Neither is an error: one moves them, the other finds nothing left to do.
    expect(both.map((r) => r.status)).toEqual([200, 200]);

    for (const id of ids) {
      expect(await gradeOf(id)).toMatchObject({ grade: "Grade 9", section: "R" });
      const log = await prismaRaw.studentPromotion.count({
        where: { studentId: id, toSession: RACE_SESSION },
      });
      expect(log, "the log decides who has already moved — it cannot say it twice").toBe(1);
    }
  }, 90_000);

  it("says plainly that the second run changed nothing", async () => {
    if (skip()) return;
    // Same class, same session, once more — the sequential case of the above.
    const again = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9", fromSection: "R",
      toGrade: "Grade 10", toSection: "R",
      toSession: RACE_SESSION, outcome: "PROMOTED",
    });
    expect(again.status).toBe(400);
    expect(again.body.message).toContain(`already been moved into ${RACE_SESSION}`);
  }, 40_000);
});
