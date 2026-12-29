import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * A seat is a place in the school, not a row in the database.
 *
 * Children who graduate or transfer out keep their records — a school has to
 * produce an old result card or a leaving certificate years later, so deleting
 * them is not an option. They were also still counted against the school's
 * seat limit, which is a fault that only appears with time: a school capped at
 * 500 that has run for four years holds every child it ever taught, and one
 * morning cannot admit anyone. The message reads *500 of 500 seats used*, and
 * the obvious response is to buy a bigger plan for pupils who are not there.
 *
 * This file was written after watching it happen on a school capped at three
 * whose three pupils had all graduated: the next admission was refused.
 *
 * INACTIVE is deliberately still a seat. It is a pause, not a departure, and
 * freeing it would let a school carry more pupils than it pays for by marking
 * them inactive.
 *
 * A throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "SeatsLeave123";
const CAP = 3;

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
  patch: (u) => request(app).patch(u).set("Authorization", `Bearer ${t}`),
});

let sa, admin, instId;
const roll = [];
let seeded = true;
let seq = 0;

/** Tries to admit one more child; returns the response. */
const admitOneMore = (label) =>
  as(admin).post("/api/students").send({
    name: label,
    grade: "Grade 10",
    section: "A",
    rollNo: `SL-${stamp}-${(seq += 1)}`,
  });

const setStatus = (id, status) => as(admin).patch(`/api/students/${id}`).send({ status });

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `seats.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Seats School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `seats.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: CAP,
    adminName: "Seats Admin",
    adminEmail,
    adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await login(adminEmail);

  for (let i = 0; i < CAP; i += 1) {
    const r = await admitOneMore(`Leaver ${i + 1}`);
    if (r.status !== 201) { seeded = false; return; }
    roll.push(r.body.data);
  }
}, 60_000);

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user.deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } }).catch(() => {});
});

const skip = () => requireSetup(seeded, "seatsafterleaving");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

describe("a school that is full", () => {
  it("refuses the next admission, which is the cap doing its job", async () => {
    if (skip()) return;
    const over = await admitOneMore("One Too Many");
    expect(over.status).toBe(400);
    expect(over.body.message).toMatch(/3 of 3 seats used/);
  });
});

describe("when a child leaves", () => {
  it("gives the seat back once they have graduated", async () => {
    if (skip()) return;
    expect((await setStatus(roll[0].id, "GRADUATED")).status).toBe(200);

    const next = await admitOneMore("Next Year's Pupil");
    expect(next.status).toBe(201);
    roll.push(next.body.data);
  });

  it("gives it back for a transfer out too", async () => {
    if (skip()) return;
    // Full again after the admission above.
    expect((await admitOneMore("Also Too Many")).status).toBe(400);

    expect((await setStatus(roll[1].id, "TRANSFERRED")).status).toBe(200);
    const next = await admitOneMore("Replacement Pupil");
    expect(next.status).toBe(201);
    roll.push(next.body.data);
  });

  it("keeps everything about them — the seat is freed, the child is not erased", async () => {
    if (skip()) return;
    const graduated = await as(admin).get(`/api/students/${roll[0].id}`);
    expect(graduated.status).toBe(200);
    expect(graduated.body.data).toMatchObject({ id: roll[0].id, status: "GRADUATED" });
    // Still on the roll the office can search, which is how an old result card
    // or a leaving certificate gets found years later.
    const listed = await as(admin).get("/api/students?limit=100");
    expect((listed.body.data ?? []).map((s) => s.id)).toContain(roll[0].id);
  });
});

describe("a pause is not a departure", () => {
  it("keeps the seat for a child marked inactive", async () => {
    if (skip()) return;
    // The school is full again at this point.
    expect((await admitOneMore("Full Again")).status).toBe(400);

    expect((await setStatus(roll[2].id, "INACTIVE")).status).toBe(200);
    const sneaky = await admitOneMore("Should Not Fit");
    expect(sneaky.status, "marking a child inactive must not free a seat").toBe(400);
  });
});

describe("what the school is told", () => {
  it("reports the seats its roll actually uses", async () => {
    if (skip()) return;
    const me = await as(admin).get("/api/institutes/me");
    const body = me.body.data ?? {};
    const used = body.seatsUsed ?? body._count?.students ?? body.students ?? null;
    if (used === null) return; // this endpoint does not report seats; the guard above does
    const live = await prismaRaw.student.count({
      where: { instituteId: instId, deletedAt: null, status: { notIn: ["GRADUATED", "TRANSFERRED"] } },
    });
    expect(used).toBe(live);
  });
});
