import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * What a teacher or a guardian can change about their own account.
 *
 * A teacher and a parent each keep a name and a phone on their staff or
 * guardian record, and a second copy on the login that signs them in. Every
 * screen in the product reads the first; `PATCH /api/auth/me` wrote only the
 * second. So a teacher could open their profile, correct their phone number,
 * be told "Profile updated", and watch the card directly above the form go on
 * showing the old value — or nothing at all. The admin side had kept the two
 * in step since it was written; this is the same thing in the other
 * direction, and these tests hold it there.
 *
 * A throwaway school, erased through the application's own lifecycle.
 */

let sa, admin, instId, seeded = true;
let teacherId, teacherEmail, parentId, parentEmail;
const made = [];
const stamp = Date.now();
const PASSWORD = "OwnProfile!2026";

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

  const adminEmail = `own.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Own Profile School ${stamp}`, city: "Lahore", phone: "03001234567",
    email: `own.school.${stamp}@test.edu`, planId: "growth", studentLimit: 50,
    adminName: "Own Admin", adminEmail, adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  made.push(instId);
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await tokenFor(adminEmail, PASSWORD);
  if (!admin) { seeded = false; return; }

  teacherEmail = `own.teacher.${stamp}@test.edu`;
  teacherId = (await as(admin).post("/api/teachers").send({
    name: "Own Teacher", email: teacherEmail, password: PASSWORD, phone: "03001111111",
  })).body.data?.id;

  parentEmail = `own.parent.${stamp}@test.edu`;
  parentId = (await as(admin).post("/api/parents").send({
    name: "Own Parent", email: parentEmail, password: PASSWORD,
    phone: "03002222222", relation: "Father",
  })).body.data?.id;

  if (!teacherId || !parentId) seeded = false;
});

afterAll(async () => {
  for (const id of made) await purgeSchool(id);
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

const skip = () => requireSetup(seeded, "ownprofile");

it("built its fixtures", () => {
  expect(seeded, "throwaway school, teacher and parent were created").toBe(true);
});

describe("a teacher editing their own profile", () => {
  it("moves the phone the staff record shows, not just the login's copy", async () => {
    if (skip()) return;
    const me = await tokenFor(teacherEmail, PASSWORD);

    const res = await as(me).patch("/api/auth/me").send({ phone: "03009998888" });
    expect(res.status).toBe(200);

    const row = await prismaRaw.teacher.findUnique({
      where: { id: teacherId },
      select: { phone: true, user: { select: { phone: true } } },
    });
    expect(row.phone, "the record every screen reads").toBe("03009998888");
    expect(row.user.phone, "and the login, still in step").toBe("03009998888");
  });

  it("shows the new phone on the screen the teacher came from", async () => {
    if (skip()) return;
    const me = await tokenFor(teacherEmail, PASSWORD);
    await as(me).patch("/api/auth/me").send({ phone: "03007776666" });

    const listed = (await as(admin).get("/api/teachers?limit=100")).body.data;
    const rows = Array.isArray(listed) ? listed : listed?.teachers ?? [];
    const mine = rows.find((t) => t.id === teacherId);
    expect(mine?.phone, "the roster the office reads").toBe("03007776666");
  });

  it("carries a new name across too", async () => {
    if (skip()) return;
    const me = await tokenFor(teacherEmail, PASSWORD);
    await as(me).patch("/api/auth/me").send({ name: "Own Teacher Renamed" });

    const row = await prismaRaw.teacher.findUnique({
      where: { id: teacherId },
      select: { name: true, user: { select: { name: true } } },
    });
    expect(row.name).toBe("Own Teacher Renamed");
    expect(row.user.name).toBe("Own Teacher Renamed");
  });

  it("leaves the phone alone when only the name is sent", async () => {
    if (skip()) return;
    const me = await tokenFor(teacherEmail, PASSWORD);
    const before = (await prismaRaw.teacher.findUnique({
      where: { id: teacherId }, select: { phone: true },
    })).phone;

    await as(me).patch("/api/auth/me").send({ name: "Own Teacher Again" });

    const after = await prismaRaw.teacher.findUnique({
      where: { id: teacherId }, select: { phone: true },
    });
    expect(after.phone, "an untouched field stays untouched").toBe(before);
  });
});

describe("a guardian editing their own profile", () => {
  it("moves the phone the school's guardian record shows", async () => {
    if (skip()) return;
    const me = await tokenFor(parentEmail, PASSWORD);

    const res = await as(me).patch("/api/auth/me").send({ phone: "03215554444" });
    expect(res.status).toBe(200);

    const row = await prismaRaw.parent.findUnique({
      where: { id: parentId },
      select: { phone: true, user: { select: { phone: true } } },
    });
    expect(row.phone, "what the office would ring").toBe("03215554444");
    expect(row.user.phone).toBe("03215554444");
  });
});

describe("changing your own password", () => {
  it("refuses the wrong current password and leaves the old one working", async () => {
    if (skip()) return;
    const me = await tokenFor(parentEmail, PASSWORD);

    const res = await as(me).post("/api/auth/change-password")
      .send({ currentPassword: "NotMyPassword9", newPassword: "Brand!New2026" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/current password is incorrect/i);

    expect(await tokenFor(parentEmail, PASSWORD), "the real one still signs in").toBeTruthy();
  });

  it("takes the new password and stops taking the old one", async () => {
    if (skip()) return;
    const me = await tokenFor(teacherEmail, PASSWORD);
    const next = "Changed!Pass2026";

    const res = await as(me).post("/api/auth/change-password")
      .send({ currentPassword: PASSWORD, newPassword: next });
    expect(res.status).toBe(200);

    expect(await tokenFor(teacherEmail, PASSWORD), "the old one is dead").toBeFalsy();
    expect(await tokenFor(teacherEmail, next), "the new one works").toBeTruthy();
  });
});
