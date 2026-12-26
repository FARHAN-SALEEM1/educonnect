import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { prismaRaw } from "../src/config/prisma.js";
import { runSweepsOnce } from "../src/services/maintenance.service.js";

/**
 * One failing sweep must not take the others down with it.
 *
 * The four sweeps shared a single try, so the first throw skipped the rest —
 * a failed token purge silently stopped subscriptions expiring, and the only
 * trace was one line saying "sweep failed" without saying which. Putting
 * overdue marking into that chain made it worse: a school's defaulter list
 * would stop updating because of an unrelated error somewhere else.
 *
 * Resolving is not proof of isolation. The old code resolved too — the outer
 * catch swallowed the throw and the remaining sweeps simply never ran. So this
 * leaves a real expired row in the database behind the failing sweep and
 * checks that it was cleared, which can only happen if the pass continued.
 */

vi.mock("../src/services/fee.service.js", () => ({
  sweepOverdueInvoices: async () => {
    throw new Error("connection terminated mid-sweep");
  },
  markOverdueForInstitute: async () => {
    throw new Error("markOverdueForInstitute is not exercised by this spec");
  },
}));

const tokenHash = `isolation-spec-${Date.now()}`;
let userId = null;
let seeded = true;

beforeAll(async () => {
  const user = await prismaRaw.user.findFirst({ select: { id: true } });
  if (!user) {
    seeded = false;
    return;
  }
  userId = user.id;

  // Expired an hour ago, so the reset-token purge is obliged to delete it.
  await prismaRaw.passwordResetToken.create({
    data: { tokenHash, userId, expiresAt: new Date(Date.now() - 60 * 60 * 1000) },
  });
});

afterAll(async () => {
  await prismaRaw.passwordResetToken.deleteMany({ where: { tokenHash } }).catch(() => {});
});

it("built its fixtures", async () => {
  const { seedPresent } = await import("./helpers/fixtures.js");
  if (!(await seedPresent())) return;
  expect(seeded, "beforeAll did not complete — every test in this file is vacuous").toBe(true);
});

it("runs the sweeps after the failing one, and says which one failed", async () => {
  if (!seeded) return;

  const before = await prismaRaw.passwordResetToken.findUnique({ where: { tokenHash } });
  expect(before, "the expired row was not created, so this proves nothing").not.toBeNull();

  const errors = [];
  const realError = console.error;
  console.error = (...args) => errors.push(args.join(" "));

  let result;
  try {
    result = await runSweepsOnce();
  } finally {
    console.error = realError;
  }

  // The pass completed rather than aborting at the throw.
  expect(result.ran).toBe(4);
  expect(result.failed).toEqual(["overdue invoices"]);

  // And a later sweep did its work, which is the part resolving cannot prove.
  const after = await prismaRaw.passwordResetToken.findUnique({ where: { tokenHash } });
  expect(after, "the reset-token purge never ran — the failing sweep stopped the pass").toBeNull();

  // The log names the sweep, so a 3am reader is not left guessing.
  expect(errors.some((e) => e.includes("overdue invoices"))).toBe(true);
});
