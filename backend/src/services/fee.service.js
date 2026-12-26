import { prisma } from "../config/prisma.js";
import { DEFAULT_TIMEZONE, todayIn } from "../utils/dates.js";
import { count as plural } from "../utils/plural.js";

/**
 * Marking unpaid challans overdue — one school at a time, always.
 *
 * This used to live only in the controller. It is here because two callers
 * need it: an admin pressing the button, and the nightly sweep. Written twice
 * it would drift, and the thing that would drift is a bulk write over money.
 */

/**
 * Flips this school's PENDING challans to OVERDUE once their due day has
 * passed in the school's own timezone.
 *
 * Takes `instituteId` rather than reading a request, because the platform-wide
 * caller has no request: a sweep that dropped the filter once flipped every
 * pending invoice on the platform and applied one school's late fee to all of
 * them. The id is not optional here and there is no "all schools" value.
 *
 * Safe to run repeatedly. It only moves PENDING → OVERDUE, so a second run in
 * the same day finds nothing left to move, and `lateFee` is assigned rather
 * than added — running twice cannot charge a family twice.
 *
 * It sends nothing. Telling guardians is `POST /api/fees/remind`, which is a
 * separate decision with its own notification toggle; if this sweep messaged
 * people, turning reminders off would stop mattering.
 */
export async function markOverdueForInstitute({ instituteId, timezone, lateFee = 0 }) {
  if (!instituteId) {
    throw new Error("markOverdueForInstitute needs an instituteId — it writes to every unpaid invoice in one school");
  }

  const zone = timezone || DEFAULT_TIMEZONE;
  const fee = Number(lateFee) || 0;

  const { count } = await prisma.feeInvoice.updateMany({
    where: {
      instituteId,
      status: "PENDING",
      /**
       * Overdue once the due day has *passed*, not the moment it begins.
       *
       * Compared against `new Date()` this turned a challan due on the 10th
       * OVERDUE at 00:00 on the 10th: the family became a defaulter, was
       * chased by a reminder and charged the late fee on the very day the fee
       * was actually due.
       */
      dueDate: { lt: todayIn(zone) },
    },
    data: { status: "OVERDUE", ...(fee && { lateFee: fee }) },
  });

  return { updated: count };
}

/**
 * The same flip for every school on the platform, each in its own timezone.
 *
 * No late fee is applied, and that is not an oversight. `lateFee` lives on the
 * invoice, not on the institute — there is nowhere to read a school's own late
 * fee policy from, so a figure here would be one this code invented and then
 * charged to a family. Marking a challan overdue is a fact about the calendar;
 * charging for it is a school's policy, and the schools have not been asked
 * yet. Until `Institute` carries that policy, the button remains the only way
 * a fee is applied, by an admin who types the amount.
 *
 * One school failing does not stop the rest: a bad timezone string or a row
 * mid-migration should cost that school its sweep, not every school theirs.
 */
export async function sweepOverdueInvoices() {
  const institutes = await prisma.institute.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, timezone: true },
  });

  let updated = 0;
  const failed = [];

  for (const institute of institutes) {
    try {
      const result = await markOverdueForInstitute({
        instituteId: institute.id,
        timezone: institute.timezone,
      });
      updated += result.updated;
    } catch (err) {
      failed.push({ institute: institute.name, reason: err.message });
    }
  }

  if (updated) console.log(`[maintenance] ${plural(updated, "challan")} marked overdue`);
  for (const f of failed) {
    console.error(`[maintenance] could not mark overdue for ${f.institute}: ${f.reason}`);
  }

  return { updated, schools: institutes.length, failed };
}
