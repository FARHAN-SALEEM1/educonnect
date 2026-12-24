/**
 * Reading dates the way the school wrote them.
 *
 * A due date, a date of birth, a day a term starts: these are days, not
 * moments. The API stores 10 December as midnight UTC on the 10th, so a
 * phone in any timezone behind UTC renders it as the 9th — a deadline a day
 * earlier than the office set, a child born a day before they were. `atUtc`
 * reads it back as the day it was written.
 *
 * A real instant — when a payment went through, when a message arrived —
 * belongs in the reader's own timezone, which is the default.
 *
 * Shared because the fees screen learned this the hard way and the result
 * card prints a date of birth on a document a school stands behind. A second
 * copy would have been a second chance to leave `atUtc` off.
 */
export const day = (iso: string | null | undefined, atUtc = false) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    ...(atUtc && { timeZone: "UTC" }),
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};
