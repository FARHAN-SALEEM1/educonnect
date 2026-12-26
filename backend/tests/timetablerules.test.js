import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * A period has to describe a lesson that could actually happen.
 *
 * Found by building a school's timetable the way a head teacher does, and
 * then trying the mistakes one makes at nine in the evening:
 *
 *   11:00 to 09:00     accepted, and printed backwards on every timetable
 *   Physics in Grade 9 accepted, though Physics is a Grade 10 subject and
 *                      nobody in the room is enrolled in it
 *   Grade 99 Z         accepted, for a class the school does not run, so the
 *                      period landed on no class page and no register
 *
 * And the one that mattered most: `updateSlot` had no rules at all. Not the
 * three above, and not the teacher clash that create had always refused — so
 * every one of them could be walked around by saving a sound period and then
 * editing it into a broken one.
 *
 * One throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "SlotRules123";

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

let admin, instId;
let seeded = true;
let maths, physics, assembly, teacher;

beforeAll(async () => {
  const sa = await login("sa@educonnect.io", "super123");
  if (!sa) {
    seeded = false;
    return;
  }

  const adminEmail = `slotrules.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Slot Rules School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `slotrules.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: 50,
    adminName: "Slot Rules Admin",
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
  if (!admin) {
    seeded = false;
    return;
  }

  const year = (
    await prismaRaw.academicSession.findFirst({
      where: { instituteId: instId, isCurrent: true },
      select: { name: true },
    })
  ).name;

  await as(admin).post("/api/classes").send({ name: "Grade 9", section: "A", code: `9A-${stamp}`, academicYear: year });
  await as(admin).post("/api/classes").send({ name: "Grade 10", section: "A", code: `10A-${stamp}`, academicYear: year });

  maths = (await as(admin).post("/api/subjects").send({ name: "Mathematics", grade: "Grade 9" })).body.data;
  physics = (await as(admin).post("/api/subjects").send({ name: "Physics", grade: "Grade 10" })).body.data;
  // No grade: a subject the whole school sits, like assembly.
  assembly = (await as(admin).post("/api/subjects").send({ name: "Assembly" })).body.data;
  teacher = (
    await as(admin).post("/api/teachers").send({
      name: "Slot Teacher",
      email: `slotteacher.${stamp}@test.edu`,
      phone: "03001112222",
      subjectIds: [maths.id],
    })
  ).body.data;
});

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user.deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } }).catch(() => {});
});

const skip = () => requireSetup(seeded, "timetablerules");

const addSlot = (over = {}) =>
  as(admin).post("/api/timetable").send({
    grade: "Grade 9",
    section: "A",
    dayOfWeek: 1,
    period: 1,
    subjectId: maths.id,
    ...over,
  });

it("built its fixtures", () => {
  if (skip()) return;
  expect(maths?.id).toBeTruthy();
  expect(physics?.id).toBeTruthy();
  expect(assembly?.id).toBeTruthy();
  expect(teacher?.id).toBeTruthy();
});

describe("adding a period", () => {
  it("refuses one that ends before it starts", async () => {
    if (skip()) return;
    const res = await addSlot({ period: 1, startTime: "11:00", endTime: "09:00" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot end at 09:00 when it starts at 11:00/);
  });

  it("refuses a subject that belongs to another grade", async () => {
    if (skip()) return;
    const res = await addSlot({ period: 1, subjectId: physics.id });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Physics is a Grade 10 subject/);
  });

  it("refuses a class the school does not run", async () => {
    if (skip()) return;
    const res = await addSlot({ grade: "Grade 99", section: "Z", period: 1, subjectId: assembly.id });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not one of the school's classes/);
  });

  it("refuses an archived class, and says it is archived", async () => {
    if (skip()) return;
    const year = (
      await prismaRaw.academicSession.findFirst({
        where: { instituteId: instId, isCurrent: true },
        select: { name: true },
      })
    ).name;
    const cls = (
      await as(admin).post("/api/classes").send({ name: "Grade 7", section: "B", code: `7B-${stamp}`, academicYear: year })
    ).body.data;
    await as(admin).patch(`/api/classes/${cls.id}/archive`).send({ archive: true });

    const res = await addSlot({ grade: "Grade 7", section: "B", period: 1, subjectId: assembly.id });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/archived/);
  });

  it("takes a subject the whole school sits", async () => {
    if (skip()) return;
    expect((await addSlot({ period: 8, subjectId: assembly.id })).status).toBe(201);
  });

  it("takes a sound period", async () => {
    if (skip()) return;
    const res = await addSlot({ period: 2, startTime: "09:00", endTime: "10:00", teacherId: teacher.id });
    expect(res.status).toBe(201);
  });

  it("still refuses the same teacher in two classes in one period", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/timetable").send({
      grade: "Grade 10",
      section: "A",
      dayOfWeek: 1,
      period: 2,
      subjectId: assembly.id,
      teacherId: teacher.id,
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already has/);
  });
});

/**
 * The same rules, through the door that had none. Each of these was a 200
 * before: a sound period saved first, then edited into a broken one.
 */
describe("editing a period", () => {
  let slotId;

  it("has a period to edit", async () => {
    if (skip()) return;
    const res = await addSlot({ period: 3, startTime: "10:00", endTime: "11:00", teacherId: teacher.id });
    expect(res.status).toBe(201);
    slotId = res.body.data.id;
  });

  it("refuses an end before its start", async () => {
    if (skip()) return;
    const res = await as(admin).patch(`/api/timetable/${slotId}`).send({ startTime: "11:00", endTime: "09:00" });
    expect(res.status).toBe(400);
  });

  it("refuses a subject from another grade", async () => {
    if (skip()) return;
    const res = await as(admin).patch(`/api/timetable/${slotId}`).send({ subjectId: physics.id });
    expect(res.status).toBe(400);
  });

  it("refuses a class the school does not run", async () => {
    if (skip()) return;
    const res = await as(admin).patch(`/api/timetable/${slotId}`).send({ grade: "Grade 99", section: "Z" });
    expect(res.status).toBe(400);
  });

  it("refuses moving a period on top of the teacher's own", async () => {
    if (skip()) return;
    const other = await as(admin).post("/api/timetable").send({
      grade: "Grade 10",
      section: "A",
      dayOfWeek: 1,
      period: 9,
      subjectId: physics.id,
      teacherId: teacher.id,
    });
    expect(other.status).toBe(201);

    const res = await as(admin).patch(`/api/timetable/${other.body.data.id}`).send({ period: 3 });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already has/);
  });

  it("still allows an ordinary edit", async () => {
    if (skip()) return;
    const res = await as(admin).patch(`/api/timetable/${slotId}`).send({ room: "Lab 2" });
    expect(res.status).toBe(200);
    expect(res.body.data.room).toBe("Lab 2");
  });

  it("leaves the period it refused to change alone", async () => {
    if (skip()) return;
    const slot = await prismaRaw.timetableSlot.findUnique({ where: { id: slotId } });
    expect(slot.startTime).toBe("10:00");
    expect(slot.endTime).toBe("11:00");
    expect(slot.grade).toBe("Grade 9");
    expect(slot.subjectId).toBe(maths.id);
  });
});
