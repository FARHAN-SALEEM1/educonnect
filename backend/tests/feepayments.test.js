import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { requireSetup } from "./helpers/fixtures.js";
import { prismaRaw } from "../src/config/prisma.js";

/**
 * Two clerks, one front desk, one challan.
 *
 * Taking a payment used to be a read and then a write: read what had been
 * paid, add this payment, write the new total. Both clerks taking Rs. 3,000
 * on the same challan in the same moment each read "nothing paid yet", each
 * worked out Rs. 3,000, and each wrote it. Both were answered "PKR 3,000
 * received". The drawer held Rs. 6,000 and the books held Rs. 3,000, the
 * family was still shown as owing the difference, and nothing anywhere said
 * a payment had been dropped — every one of those requests returned 200.
 *
 * Six at once lost Rs. 4,000 of Rs. 6,000.
 *
 * This is the worst shape a bug can take in this product: it is silent, it is
 * money, and the record it corrupts is the one a family is judged by. The
 * challan is locked for the length of the write now, and these tests exist to
 * keep it that way.
 *
 * One throwaway school, deleted in afterAll.
 */

const stamp = Date.now();
const PASSWORD = "FeePaySpec123";

const login = async (email, password = PASSWORD) => {
  const res = await request(app).post("/api/auth/login").send({ email, password });
  return res.status === 200 ? res.body.data.accessToken : null;
};
const as = (t) => ({
  get: (u) => request(app).get(u).set("Authorization", `Bearer ${t}`),
  post: (u) => request(app).post(u).set("Authorization", `Bearer ${t}`),
});

let sa, admin, instId, studentId;
let seeded = true;
let periodSeq = 0;
const nextPeriod = () => {
  const n = periodSeq++;
  return `${2041 + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};

/** Rs. 11,500 — a realistic monthly challan. */
const ITEMS = [
  { head: "TUITION", amount: 10000 },
  { head: "TRANSPORT", label: "Route 3", amount: 1500 },
];
const DUE = 11500;

beforeAll(async () => {
  sa = await login("sa@educonnect.io", "super123");
  if (!sa) { seeded = false; return; }

  const adminEmail = `feepay.admin.${stamp}@test.edu`;
  const signup = await request(app).post("/api/auth/signup").send({
    name: `Fee Pay School ${stamp}`,
    city: "Lahore",
    phone: "03001234567",
    email: `feepay.school.${stamp}@test.edu`,
    planId: "growth",
    studentLimit: 40,
    adminName: "Fee Admin",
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

  const s = await as(admin).post("/api/students").send({
    name: "Ahmed Raza",
    grade: "Grade 4",
    section: "A",
    rollNo: `FP-${stamp}`,
  });
  studentId = s.body.data?.id;
  if (!studentId) seeded = false;
}, 90_000);

afterAll(async () => {
  if (instId) await prismaRaw.institute.delete({ where: { id: instId } }).catch(() => {});
  await prismaRaw.user
    .deleteMany({ where: { email: { contains: `.${stamp}@test.edu` } } })
    .catch(() => {});
});

const skip = () => requireSetup(seeded, "feepayments");

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

/** A fresh Rs. 11,500 challan, each in its own month so none collides. */
const challan = async () =>
  (await as(admin).post("/api/fees").send({ studentId, period: nextPeriod(), items: ITEMS }))
    .body.data;

const pay = (id, paidAmount) =>
  as(admin).post(`/api/fees/${id}/pay`).send({ paidAmount, method: "Cash" });

/** What the books say, read straight from the database. */
const onFile = async (id) =>
  prismaRaw.feeInvoice.findUnique({
    where: { id },
    select: { paidAmount: true, status: true },
  });

describe("taking a payment", () => {
  it("adds instalments up, one after the other", async () => {
    if (skip()) return;
    const inv = await challan();
    expect((await pay(inv.id, 3000)).status).toBe(200);
    expect((await pay(inv.id, 3000)).status).toBe(200);
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: 6000, status: "PENDING" });
  }, 40_000);

  it("keeps both when two clerks take one at the same moment", async () => {
    if (skip()) return;
    const inv = await challan();
    const both = await Promise.all([pay(inv.id, 3000), pay(inv.id, 3000)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    // Rs. 3,000 here means a payment was taken and never recorded.
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: 6000 });
  }, 40_000);

  it("keeps all six of them", async () => {
    if (skip()) return;
    const inv = await challan();
    const six = await Promise.all(Array.from({ length: 6 }, () => pay(inv.id, 1000)));
    expect(six.every((r) => r.status === 200)).toBe(true);
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: 6000 });
  }, 40_000);

  it("settles the challan once the whole balance is in", async () => {
    if (skip()) return;
    const inv = await challan();
    await pay(inv.id, 8000);
    const last = await pay(inv.id, 3500);
    expect(last.status).toBe(200);
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: DUE, status: "PAID" });
  }, 40_000);
});

describe("refusing more than is owed", () => {
  it("takes one of two clerks who both take the whole balance, and tells the other why", async () => {
    if (skip()) return;
    const inv = await challan();
    const both = await Promise.all([pay(inv.id, DUE), pay(inv.id, DUE)]);
    const codes = both.map((r) => r.status).sort();
    expect(codes).toEqual([200, 400]);
    // The family must not be billed twice, and the clerk who lost must be told.
    expect(both.find((r) => r.status === 400).body.message).toMatch(/already paid in full/i);
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: DUE, status: "PAID" });
  }, 40_000);

  it("refuses an overpayment against the balance as it stands, not as it was read", async () => {
    if (skip()) return;
    const inv = await challan();
    await pay(inv.id, 10000);
    const over = await pay(inv.id, 3000);
    expect(over.status).toBe(400);
    expect(over.body.message).toMatch(/1,500/);
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: 10000 });
  }, 40_000);

  it("still refuses nothing and less than nothing", async () => {
    if (skip()) return;
    const inv = await challan();
    // Zero reaches the handler and is refused there; a negative never gets
    // that far, because the schema rejects it first. Both are refusals, and
    // which layer catches them is worth pinning so neither quietly stops.
    expect((await pay(inv.id, 0)).status).toBe(400);
    expect((await pay(inv.id, -500)).status).toBe(422);
    // Null, not zero: a challan nobody has paid has never had the column
    // written. The handler reads it as `?? 0`, which is why both refusals
    // above work at all.
    expect(await onFile(inv.id)).toMatchObject({ paidAmount: null });
  }, 40_000);
});
