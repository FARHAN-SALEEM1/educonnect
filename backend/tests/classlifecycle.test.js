import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * A class and the children in it must stay together.
 *
 * An AcademicClass holds no student rows. Its roster is everyone whose
 * `grade`/`section` match its `name`/`section` — the same pair the register,
 * the gradebook and the parent timetable read. That keeps one source of truth,
 * and it means anything that changes one side without the other quietly
 * separates a class from its class.
 *
 * Three ways it did, all found by setting a school up from scratch and doing
 * what a head teacher does in their first week:
 *
 *   rename a class     the class emptied itself; thirty children kept the old
 *                      section and belonged to no class at all
 *   archive a class    hidden with its students still in it — on the roll,
 *                      still marked present, on no class list
 *   promote a year     students moved into "Grade 10 A" when no such class
 *                      existed, so the Classes screen never showed them
 *
 * None of the three reported anything. The promotion even said it had worked.
 *
 * One throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "ClassLife123";
const YEAR = "2026-27";
/** A campus code has to stay short — it sits beside every roll number. */
const tail = String(stamp).slice(-5);

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
  patch: (u) => request(app).patch(u).set("Authorization", `Bearer ${t}`),
  delete: (u) => request(app).delete(u).set("Authorization", `Bearer ${t}`),
});

let sa, admin, instId;
let seeded = true;

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) {
    seeded = false;
    return;
  }

  const adminEmail = `classlife.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Class Life School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `classlife.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: 100,
    adminName: "Class Life Admin",
    adminEmail,
    adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) {
    seeded = false;
    return;
  }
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

const skip = () => requireSetup(seeded, "classlifecycle");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

const makeClass = (name, section, code) =>
  as(admin).post("/api/classes").send({ name, section, code, academicYear: YEAR });

const admit = (name, grade, section, tag) =>
  as(admin)
    .post("/api/students")
    .send({ name, grade, section, rollNo: `${tag}-${stamp}` });

const rosterOf = async (id) => (await as(admin).get(`/api/classes/${id}`)).body.data.students;

describe("naming a class", () => {
  it("refuses a second class with the same name and section in one year", async () => {
    if (skip()) return;
    expect((await makeClass("Grade 1", "A", "1A")).status).toBe(201);

    const again = await makeClass("Grade 1", "A", "1A-DUP");
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/already exists/i);
  });

  it("refuses a code another class already answers to", async () => {
    if (skip()) return;
    const clash = await makeClass("Grade 2", "A", "1A");
    expect(clash.status).toBe(409);
    expect(clash.body.message).toMatch(/1A/);
  });
});

describe("renaming a class", () => {
  let cls, moved;

  it("takes its students with it", async () => {
    if (skip()) return;
    cls = (await makeClass("Grade 5", "A", "5A")).body.data.id;
    await admit("Rename Child 1", "Grade 5", "A", "RN1");
    await admit("Rename Child 2", "Grade 5", "A", "RN2");
    expect(await rosterOf(cls)).toHaveLength(2);

    const res = await as(admin).patch(`/api/classes/${cls}`).send({ section: "B" });
    expect(res.status).toBe(200);

    const after = await rosterOf(cls);
    expect(after, "a rename that empties the class is a disappearance").toHaveLength(2);
    expect(res.body.message).toMatch(/2 students moved with it/);
    moved = after.map((s) => s.id);
  });

  it("leaves nobody behind under the old name", async () => {
    if (skip()) return;
    const stranded = await prismaRaw.student.count({
      where: { instituteId: instId, grade: "Grade 5", section: "A", deletedAt: null },
    });
    expect(stranded, "the old grade/section should hold nobody now").toBe(0);

    const rows = await prismaRaw.student.findMany({
      where: { id: { in: moved } },
      select: { grade: true, section: true },
    });
    expect(rows.every((r) => r.grade === "Grade 5" && r.section === "B")).toBe(true);
  });

  it("moves the timetable with them, since it reads the same pair", async () => {
    if (skip()) return;
    const slots = await prismaRaw.timetableSlot.count({
      where: { instituteId: instId, grade: "Grade 5", section: "A" },
    });
    expect(slots, "a period left under the old section belongs to no class").toBe(0);
  });

  it("changes nothing else when only the room is edited", async () => {
    if (skip()) return;
    const before = await rosterOf(cls);
    const res = await as(admin).patch(`/api/classes/${cls}`).send({ room: "R-12" });

    expect(res.body.message, "no students moved, so none should be claimed").toBe("Class updated");
    expect(await rosterOf(cls)).toHaveLength(before.length);
  });
});

describe("archiving a class", () => {
  it("will not hide one that still has children in it", async () => {
    if (skip()) return;
    const cls = (await makeClass("Grade 6", "A", "6A")).body.data.id;
    await admit("Archive Child", "Grade 6", "A", "AR1");

    const res = await as(admin).patch(`/api/classes/${cls}/archive`).send({});

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/still has 1 student/);
    expect(res.body.message, "it should say what to do about it").toMatch(/Promote|move them/i);

    const still = await prismaRaw.academicClass.findUnique({ where: { id: cls } });
    expect(still.isArchived, "a refused archive must not half-apply").toBe(false);
  });

  it("archives one the year has been promoted out of", async () => {
    if (skip()) return;
    const cls = (await makeClass("Grade 7", "A", "7A")).body.data.id;

    expect((await as(admin).patch(`/api/classes/${cls}/archive`).send({})).status).toBe(200);
    expect((await as(admin).get("/api/classes")).body.data.some((c) => c.id === cls)).toBe(false);
  });

  it("takes no new students once it is archived", async () => {
    if (skip()) return;
    const cls = (await as(admin).get("/api/classes?includeArchived=true")).body.data.find(
      (c) => c.code === "7A"
    ).id;
    const child = await admit("Late Arrival", "Grade 1", "A", "LA1");

    const res = await as(admin)
      .post(`/api/classes/${cls}/students`)
      .send({ studentIds: [child.body.data.id] });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/archived/i);
  });
});

describe("promoting a year into the next one", () => {
  it("creates the class it is moving them into", async () => {
    if (skip()) return;
    await makeClass("Grade 9", "A", "9A");
    await admit("Promote Child 1", "Grade 9", "A", "PR1");
    await admit("Promote Child 2", "Grade 9", "A", "PR2");

    const res = await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9",
      fromSection: "A",
      toGrade: "Grade 10",
      toSection: "A",
      toSession: "2027-28",
      outcome: "PROMOTED",
    });
    expect(res.status).toBe(200);

    const made = await prismaRaw.academicClass.findFirst({
      where: { instituteId: instId, academicYear: "2027-28", name: "Grade 10", section: "A" },
    });
    expect(made, "they moved into a class that did not exist").toBeTruthy();
    expect(made.code, "a code the school would plausibly have typed").toBe("10A");
  });

  it("puts the promoted students in it", async () => {
    if (skip()) return;
    const cls = (await as(admin).get("/api/classes?academicYear=2027-28")).body.data.find(
      (c) => c.name === "Grade 10" && c.section === "A"
    );
    expect(cls.studentCount).toBe(2);
  });

  it("reuses the class when the same year is promoted again", async () => {
    if (skip()) return;
    await admit("Promote Child 3", "Grade 9", "A", "PR3");

    await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 9",
      fromSection: "A",
      toGrade: "Grade 10",
      toSection: "A",
      toSession: "2027-28",
      outcome: "PROMOTED",
    });

    const rows = await prismaRaw.academicClass.findMany({
      where: { instituteId: instId, academicYear: "2027-28", name: "Grade 10", section: "A" },
    });
    expect(rows, "a second promotion must not make a second class").toHaveLength(1);
  });

  it("makes no class for a year that is graduating", async () => {
    if (skip()) return;
    await makeClass("Grade 12", "A", "12A");
    await admit("Leaver", "Grade 12", "A", "LV1");

    await as(admin).post("/api/students/promote").send({
      fromGrade: "Grade 12",
      fromSection: "A",
      toSession: "2027-28",
      outcome: "GRADUATED",
    });

    const rows = await prismaRaw.academicClass.count({
      where: { instituteId: instId, academicYear: "2027-28", name: "Grade 12" },
    });
    expect(rows, "a graduating class moves into nothing").toBe(0);
  });
});

describe("when two class rows could claim the same children", () => {
  /**
   * A student carries one grade and one section, with no year on them. Set up
   * next year's "Grade 3 A" while this year's still has children in it and
   * both rows counted the same child — neither number wrong on its own, and
   * together they said the school had twice the students it has.
   */
  it("counts them under the year the school is running", async () => {
    if (skip()) return;
    await makeClass("Grade 3", "A", "3A");
    await admit("Shared Child", "Grade 3", "A", "SH1");
    const next = await as(admin)
      .post("/api/classes")
      .send({ name: "Grade 3", section: "A", code: "3A-NEXT", academicYear: "2028-29" });
    expect(next.status, "the same name and section is fine in another year").toBe(201);

    const rows = (await as(admin).get("/api/classes?includeArchived=true")).body.data.filter(
      (c) => c.name === "Grade 3" && c.section === "A"
    );
    const counted = rows.filter((c) => c.studentCount > 0);

    expect(counted, "exactly one row may hold the roster").toHaveLength(1);
    expect(counted[0].academicYear).toBe(YEAR);
    expect(rows.find((c) => c.academicYear !== YEAR).holdsTheRoster).toBe(false);
  });
});

describe("how a grade is spelled", () => {
  /**
   * The roster matches the pair exactly, so a school with a "Grade 4 / A"
   * that admits somebody as "grade 4 / a" has made a child invisible to
   * their own class, their register and their result card.
   */
  it("admits a child into the class they meant, whatever the case", async () => {
    if (skip()) return;
    const cls = (await makeClass("Grade 4", "A", "4A")).body.data.id;
    const made = await admit("Lowercase Child", "grade 4", "a", "LC1");

    expect(made.status).toBe(201);
    expect(made.body.data.grade, "spelled the way the class spells it").toBe("Grade 4");
    expect(made.body.data.section).toBe("A");
    expect(await rosterOf(cls)).toHaveLength(1);
  });

  it("does the same when a student is edited into a class", async () => {
    if (skip()) return;
    const cls = (await makeClass("Grade 4", "B", "4B")).body.data.id;
    const made = await admit("Edited Child", "Grade 1", "A", "EC1");

    await as(admin).patch(`/api/students/${made.body.data.id}`).send({ grade: "GRADE 4", section: "b" });

    expect(await rosterOf(cls)).toHaveLength(1);
  });

  it("leaves a spelling alone when no class claims it", async () => {
    if (skip()) return;
    const made = await admit("Free Agent", "Playgroup", "Morning", "FA1");
    expect(made.body.data.grade, "nothing to snap to, so nothing is rewritten").toBe("Playgroup");
    expect(made.body.data.section).toBe("Morning");

    // And the school then names the class, as it would have to.
    await makeClass("Playgroup", "Morning", "PGM");
  });
});

describe("assigning into a class from another year", () => {
  it("is refused, because it would move them out of this year's register", async () => {
    if (skip()) return;
    const old = await as(admin)
      .post("/api/classes")
      .send({ name: "Grade 8", section: "A", code: "8A-OLD", academicYear: "2024-25" });
    const child = await admit("Time Traveller", "Grade 1", "A", "TT1");

    const res = await as(admin)
      .post(`/api/classes/${old.body.data.id}/students`)
      .send({ studentIds: [child.body.data.id] });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/2024-25/);
    expect(res.body.message, "and say which year it is running").toMatch(new RegExp(YEAR));

    const after = await prismaRaw.student.findUnique({ where: { id: child.body.data.id } });
    expect(after.grade, "a refused assignment must not half-apply").toBe("Grade 1");
  });
});

describe("a class teacher who leaves", () => {
  /**
   * Removing a teacher already released their subjects and their timetable
   * periods, with a comment explaining why: a soft delete never fires the
   * schema's own SetNull, and the nested include that reads a teacher is not
   * something the soft-delete extension reaches.
   *
   * Classes were added after that was written and were missed the same way,
   * so a class went on naming a class teacher who had left the school — the
   * one person a parent is told to ask for.
   */
  it("stops being named by the class", async () => {
    if (skip()) return;
    const cls = (await makeClass("Grade 20", "A", "20A")).body.data.id;
    const teacher = await as(admin)
      .post("/api/teachers")
      .send({ name: "Departing Sir", email: `departing.${stamp}@test.edu` });

    const set = await as(admin)
      .patch(`/api/classes/${cls}`)
      .send({ classTeacherId: teacher.body.data.id });
    expect(set.body.data.classTeacher?.name).toBe("Departing Sir");

    const removed = await as(admin).delete(`/api/teachers/${teacher.body.data.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.message, "it should say the class now needs one").toMatch(
      /1 class needs a class teacher/
    );

    const after = (await as(admin).get(`/api/classes/${cls}`)).body.data;
    expect(after.classTeacher, "a class cannot be led by somebody who has left").toBeNull();
  });

  it("refuses a teacher from another school in the first place", async () => {
    if (skip()) return;
    const outsider = await prismaRaw.teacher.findFirst({
      where: { instituteId: { not: instId }, deletedAt: null },
      select: { id: true },
    });
    if (!outsider) return;

    const cls = (await makeClass("Grade 21", "A", "21A")).body.data.id;
    const res = await as(admin).patch(`/api/classes/${cls}`).send({ classTeacherId: outsider.id });

    expect(res.status).toBe(400);
  });
});

/**
 * A grade and a section name one class *at one campus*.
 *
 * A school running Gulberg and DHA runs a Grade 8 A at each. Before the class
 * carried a campus, the second was refused as a duplicate, and the first one
 * silently listed both campuses' children on one roster — so neither campus
 * could see its own class.
 */
describe("a school with more than one campus", () => {
  let gulberg, dha, atGulberg, atDha;

  it("built its campuses", async () => {
    if (skip()) return;
    gulberg = (await as(admin).post("/api/branches").send({ name: "Gulberg Campus", code: `G${tail}`, isMain: true })).body.data;
    dha = (await as(admin).post("/api/branches").send({ name: "DHA Campus", code: `D${tail}` })).body.data;
    expect(gulberg?.id).toBeTruthy();
    expect(dha?.id).toBeTruthy();
  });

  it("lets each campus run its own Grade 8 A", async () => {
    if (skip()) return;
    atGulberg = await as(admin).post("/api/classes")
      .send({ name: "Grade 8", section: "A", code: `8A-GLB-${stamp}`, academicYear: YEAR, branchId: gulberg.id });
    atDha = await as(admin).post("/api/classes")
      .send({ name: "Grade 8", section: "A", code: `8A-DHA-${stamp}`, academicYear: YEAR, branchId: dha.id });

    expect(atGulberg.status).toBe(201);
    expect(atDha.status, "the second campus could not open the same grade").toBe(201);
  });

  it("still refuses a second Grade 8 A at the same campus", async () => {
    if (skip()) return;
    const again = await as(admin).post("/api/classes")
      .send({ name: "Grade 8", section: "A", code: `8A-X-${stamp}`, academicYear: YEAR, branchId: gulberg.id });
    expect(again.status).toBe(409);
  });

  it("gives each campus only its own children", async () => {
    if (skip()) return;
    await as(admin).post("/api/students")
      .send({ name: "Gulberg Child", grade: "Grade 8", section: "A", rollNo: `GC-${stamp}`, branchId: gulberg.id });
    await as(admin).post("/api/students")
      .send({ name: "DHA Child", grade: "Grade 8", section: "A", rollNo: `DC-${stamp}`, branchId: dha.id });

    expect((await rosterOf(atGulberg.body.data.id)).map((s) => s.name)).toEqual(["Gulberg Child"]);
    expect((await rosterOf(atDha.body.data.id)).map((s) => s.name)).toEqual(["DHA Child"]);
  });

  it("counts each campus class once on the list", async () => {
    if (skip()) return;
    // By name, so it survives the session the promotion test rolls over.
    const list = (await as(admin).get(`/api/classes?academicYear=${YEAR}`)).body.data
      .filter((c) => c.name === "Grade 8" && c.section === "A");
    expect(list).toHaveLength(2);
    expect(list.every((c) => c.studentCount === 1), "a campus class counted the other campus too").toBe(true);
    expect(list.every((c) => c.holdsTheRoster)).toBe(true);
  });

  it("refuses a campus that belongs to another school", async () => {
    if (skip()) return;
    const outsider = await prismaRaw.branch.findFirst({
      where: { instituteId: { not: instId }, deletedAt: null },
      select: { id: true },
    });
    if (!outsider) return;
    const res = await as(admin).post("/api/classes")
      .send({ name: "Grade 7", section: "A", code: `7A-X-${stamp}`, academicYear: YEAR, branchId: outsider.id });
    expect(res.status).toBe(400);
  });
});

describe("when the dust settles", () => {
  /**
   * The check a head teacher would actually make: is every child on the roll
   * in a class the Classes screen can show them in?
   */
  it("every student on the roll belongs to a class that exists", async () => {
    if (skip()) return;
    const roster = (await as(admin).get("/api/students?limit=200")).body.data;
    const classes = (await as(admin).get("/api/classes?includeArchived=true")).body.data;

    const homeless = roster
      .filter((s) => s.status !== "GRADUATED")
      .filter((s) => !classes.some((c) => c.name === s.grade && c.section === s.section))
      .map((s) => `${s.name} (${s.grade} ${s.section})`);

    expect(homeless, "these children sit in a grade/section no class answers to").toEqual([]);
  });
});
