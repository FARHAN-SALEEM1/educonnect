import { prisma } from "../config/prisma.js";
import { count as plural } from "../utils/plural.js";
import { sweepOverdueInvoices } from "./fee.service.js";

/**
 * Housekeeping that would otherwise grow unbounded.
 *
 * Every login writes a refresh-token row, and rotation writes another. Without
 * a sweep the table grows forever — on a busy school that is thousands of dead
 * rows a week, all of them indexed.
 */
export async function purgeExpiredTokens() {
  const cutoff = new Date();
  // Keep recently-revoked rows briefly: they make token-reuse attacks visible
  // in the audit trail rather than silently absent.
  const revokedCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const { count } = await prisma.refreshToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: revokedCutoff } }],
    },
  });

  if (count) console.log(`[maintenance] purged ${plural(count,"expired refresh token")}`);
  return count;
}

/** Expired password-reset links are useless; don't keep them around. */
export async function purgeExpiredResetTokens() {
  const { count } = await prisma.passwordResetToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { not: null } }],
    },
  });

  if (count) console.log(`[maintenance] purged ${plural(count,"used/expired reset token")}`);
  return count;
}

/**
 * Flips cancelled subscriptions to EXPIRED once their paid period ends.
 *
 * Access control does NOT depend on this running — `accessBlock()` computes
 * expiry from the date on every request, so a lapsed institute is locked out
 * immediately. This sweep exists so the stored status matches reality for
 * listings, reports and the super-admin view.
 */
export async function expireLapsedSubscriptions() {
  const { count } = await prisma.institute.updateMany({
    where: {
      cancelAtPeriodEnd: true,
      subscriptionEndsAt: { lte: new Date() },
      status: { in: ["ACTIVE", "PENDING"] },
    },
    data: { status: "EXPIRED" },
  });

  if (count) console.log(`[maintenance] ${plural(count,"subscription")} expired`);
  return count;
}

/**
 * Runs the sweeps on an interval. Deliberately in-process rather than a cron
 * container: one less moving part to deploy, and the work is trivial.
 *
 * Every sweep here is safe to run repeatedly and safe to run twice at once,
 * which is what makes this survive a second instance: the purges delete rows
 * that are already dead, and the two status flips only move a record one way.
 * Nothing here sends anything — if a sweep messaged people, a restart loop
 * would mean a guardian being texted every few minutes.
 *
 * Six hours is a lag, not a deadline. A challan due on the 10th becomes
 * overdue at midnight on the 11th in the school's own timezone, and this
 * notices within six hours of that — so a school opening the Fees screen
 * early on the 11th can still see PENDING for a short while. Faster polling
 * would be cheap; a school needing the flip to the minute needs a real
 * scheduler, not a shorter interval.
 */
const SWEEPS = [
  ["overdue invoices", sweepOverdueInvoices],
  ["lapsed subscriptions", expireLapsedSubscriptions],
  ["expired refresh tokens", purgeExpiredTokens],
  ["expired reset tokens", purgeExpiredResetTokens],
];

/**
 * One pass of every sweep. Each stands alone.
 *
 * These shared one try, so the first throw skipped the rest — a failed token
 * purge silently stopped subscriptions expiring. With overdue marking in the
 * chain that would have cost a school its defaulter list over an unrelated
 * error, so a failure now costs only its own sweep and says which one it was.
 *
 * Exported so that isolation can be tested rather than assumed: a test can
 * make one sweep throw and check the others still ran.
 */
export async function runSweepsOnce() {
  const failed = [];

  for (const [name, sweep] of SWEEPS) {
    try {
      await sweep();
    } catch (err) {
      failed.push(name);
      console.error(`[maintenance] ${name}: sweep failed:`, err.message);
    }
  }

  return { ran: SWEEPS.length, failed };
}

export function startMaintenance({ intervalHours = 6 } = {}) {
  const run = () => runSweepsOnce();

  run();
  const timer = setInterval(run, intervalHours * 60 * 60 * 1000);
  // Don't hold the process open on shutdown.
  timer.unref();
  return timer;
}
