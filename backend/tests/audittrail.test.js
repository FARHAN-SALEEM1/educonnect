import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prismaRaw } from "../src/config/prisma.js";
import { requireSetup } from "./helpers/fixtures.js";

/**
 * What the system can still tell a school after a record has been changed or
 * removed.
 *
 * Attendance and marks are the two things a school gets challenged about —
 * "it said present yesterday", "that grade was higher last week" — and neither
 * row keeps a history of its own. `Attendance.markedById` only ever names
 * whoever touched it last, an assessment update overwrites the figure and
 * recomputes the average from the new one, and a delete leaves nothing at all.
 * Five write paths used to run without an audit entry, so each of those
 * questions had no answer.
 *
 * These tests also pin the *limit* of what is recorded. AuditLog has no
 * relation to Student and purging a student does not reach it, so a teacher's
 * free-text remark about a child must not be copied into `meta` — it would
 * outlive the erase it is supposed to respect.
 *
 * A throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "AuditSpec123";
let sa, admin, instId, studentId, enrollmentId, assessmentId;
let seeded = true;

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

/** The newest audit row for an action in this throwaway school. */
const latest = (action) =>
  prismaRaw.auditLog.findFirst({
    where: { instituteId: instId, action },
    orderBy: { createdAt: "desc" },
  });

const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `audit.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Audit School ${stamp}`, city: "Lahore", phone: "03001234567",
    email: `audit.school.${stamp}@test.edu`, planId: "growth", studentLimit: 50,
    adminName: "Audit Admin", adminEmail, adminPassword: PASSWORD,
  });
  instId = signup.body.data?.institute?.id;
  if (!instId) { seeded = false; return; }
  await as(sa).patch(`/api/institutes/${instId}/status`).send({ status: "ACTIVE" });
  admin = await login(adminEmail);
  if (!admin) { seeded = false; return; }

  studentId = (await as(admin).post("/api/students").send({
    name: "Audit Ayesha", grade: "Grade 6", section: "A", rollNo: `AU-1-${stamp}`,
  })).body.data?.id;

  const subjectId = (await as(admin).post("/api/subjects").send({
    name: `Audit Maths ${stamp}`, grade: "Grade 6",
  })).body.data?.id;

  if (studentId && subjectId) {
    const enrol = await as(admin).post("/api/subjects/enroll").send({ studentId, subjectId });
    enrollmentId = enrol.body.data?.id;
    const assessment = await as(admin).post("/api/assessments").send({
      studentId, subjectId, title: "Audit Quiz", obtained: 40, total: 50,
    });
    assessmentId = assessment.body.data?.id;
  }

  if (!studentId || !assessmentId) seeded = false;
});

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user.deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } }).catch(() => {});
});

const skip = () => requireSetup(seeded, "audittrail");

describe("a mark on a register that was later changed", () => {
  let attendanceId;

  it("records who marked it, and for which child on which day", async () => {
    if (skip()) return;
    const res = await as(admin).post("/api/attendance").send({
      studentId, date: yesterday(), status: "ABSENT", remarks: "Said he was unwell",
    });
    expect(res.status).toBe(201);
    attendanceId = res.body.data.id;

    const entry = await latest("attendance.mark");
    expect(entry, "marking one child absent must leave a trail").toBeTruthy();
    expect(entry.entityId).toBe(attendanceId);
    expect(entry.meta.studentId).toBe(studentId);
    expect(entry.meta.status).toBe("ABSENT");
    expect(entry.userId).toBeTruthy();
  });

  it("records the value before as well as after", async () => {
    if (skip() || !attendanceId) return;
    const res = await as(admin).patch(`/api/attendance/${attendanceId}`).send({ status: "PRESENT" });
    expect(res.status).toBe(200);

    const entry = await latest("attendance.update");
    expect(entry, "a changed mark must say what it was").toBeTruthy();
    expect(entry.meta.from).toBe("ABSENT");
    expect(entry.meta.to).toBe("PRESENT");
    // The remark went from text to null, which is a change worth knowing about.
    expect(entry.meta.remarksChanged).toBe(true);
  });

  it("keeps the evidence after the row itself is gone", async () => {
    if (skip() || !attendanceId) return;
    const res = await as(admin).delete(`/api/attendance/${attendanceId}`);
    expect(res.status).toBe(200);
    expect(await prismaRaw.attendance.findUnique({ where: { id: attendanceId } })).toBeNull();

    const entry = await latest("attendance.delete");
    expect(entry, "deleting a day's mark must leave a trail").toBeTruthy();
    expect(entry.entityId).toBe(attendanceId);
    expect(entry.meta.studentId).toBe(studentId);
    expect(entry.meta.status).toBe("PRESENT");
  });

  it("never copies a teacher's note about a child into the trail", async () => {
    if (skip()) return;
    const note = `Private note ${stamp}`;
    const marked = await as(admin).post("/api/attendance").send({
      studentId, date: yesterday(), status: "LATE", remarks: note,
    });
    expect([200, 201]).toContain(marked.status);

    // AuditLog has no relation to Student and a purge does not reach it, so a
    // remark copied here would outlive the child's erasure.
    const rows = await prismaRaw.auditLog.findMany({ where: { instituteId: instId } });
    const asText = JSON.stringify(rows.map((r) => r.meta));
    expect(asText).not.toContain(note);
    expect(asText).not.toContain("Said he was unwell");

    await as(admin).delete(`/api/attendance/${marked.body.data.id}`).catch(() => {});
  });
});

describe("a mark in the grade book that was later changed", () => {
  it("records the figure before as well as after", async () => {
    if (skip()) return;
    const res = await as(admin).patch(`/api/assessments/${assessmentId}`).send({ obtained: 48 });
    expect(res.status).toBe(200);

    const entry = await latest("assessment.update");
    expect(entry, "a changed grade must say what it was").toBeTruthy();
    expect(entry.entityId).toBe(assessmentId);
    expect(entry.meta.from.obtained).toBe(40);
    expect(entry.meta.to.obtained).toBe(48);
    expect(entry.meta.from.total).toBe(50);
    expect(entry.userId).toBeTruthy();
  });

  it("records what a removed grade was", async () => {
    if (skip()) return;
    const res = await as(admin).delete(`/api/assessments/${assessmentId}`);
    expect(res.status).toBe(200);

    const entry = await latest("assessment.delete");
    expect(entry, "removing a grade moves the average; it must leave a trail").toBeTruthy();
    expect(entry.entityId).toBe(assessmentId);
    expect(entry.meta.obtained).toBe(48);
    expect(entry.meta.total).toBe(50);
    expect(entry.meta.title).toBe("Audit Quiz");
  });
});

describe("a message the sender withdrew", () => {
  it("records that it existed and to whom, and not what it said", async () => {
    if (skip()) return;
    const contacts = await as(admin).get("/api/messages/contacts");
    const to = contacts.body.data?.[0]?.id;
    if (!to) return;

    const body = `Audit body ${stamp}`;
    const sent = await as(admin).post("/api/messages").send({
      recipientId: to, subject: `Audit subject ${stamp}`, body,
    });
    if (sent.status !== 201) return;

    const del = await as(admin).delete(`/api/messages/${sent.body.data.id}`);
    expect(del.status).toBe(200);

    const entry = await latest("message.delete");
    expect(entry, "a withdrawn message must leave a trail").toBeTruthy();
    expect(entry.meta.recipientId).toBe(to);
    expect(entry.meta.sentAt).toBeTruthy();

    // Establishing that a message existed is the point. Reading what a teacher
    // wrote and then withdrew is not.
    expect(JSON.stringify(entry.meta)).not.toContain(body);
    expect(JSON.stringify(entry.meta)).not.toContain("Audit subject");
  });
});
