/**
 * Reading a roster the way a school actually wrote it.
 *
 * A form is strict on purpose. Someone is sitting in front of it, there is one
 * field, and `0300-1234567` comes back with "digits only" rather than being
 * quietly rewritten — see `validators/common.js`, which says so. That is the
 * right call for one number typed by one person.
 *
 * It is the wrong call for five hundred rows a school exported from the
 * register it has kept for years. A real file arrives with phone numbers
 * written every way Pakistan writes them and dates in whatever Excel's local
 * format is, which here is day first. Holding that file to the form's rules
 * rejected four rows in five on the first realistic test of this path — and
 * "fix four hundred rows by hand, then try again" is the same sentence as
 * "don't use this".
 *
 * So the import tidies first and validates after. Two rules keep that honest:
 *
 *   1. **Only where there is one possible reading.** Stripping a dash cannot
 *      change which number it is. Guessing between the 3rd of April and the
 *      4th of March could change a child's birthday, so an ambiguous date is
 *      read by the convention the file was written in and the choice is
 *      reported, never silently assumed to be right.
 *   2. **Say what changed.** The import result names how many values were
 *      tidied and how the dates were read, so a head teacher can check rather
 *      than discover it a year later on a birthday list.
 *
 * Nothing here loosens a rule. Each value still goes through exactly the same
 * validator as every other route; tidying only decides what that validator is
 * handed.
 */

/** Month names as a spreadsheet writes them, long and short, any case. */
const MONTHS = new Map(
  [
    ["jan", 1], ["january", 1], ["feb", 2], ["february", 2],
    ["mar", 3], ["march", 3], ["apr", 4], ["april", 4],
    ["may", 5], ["jun", 6], ["june", 6], ["jul", 7], ["july", 7],
    ["aug", 8], ["august", 8], ["sep", 9], ["sept", 9], ["september", 9],
    ["oct", 10], ["october", 10], ["nov", 11], ["november", 11],
    ["dec", 12], ["december", 12],
  ]
);

/**
 * A Pakistani mobile number, however it was written.
 *
 * Returns `{ value, changed }` — the value is handed to the ordinary phone
 * validator, which still has the final say on whether it is a real number.
 * Anything this cannot confidently read is passed through untouched so the
 * validator produces its usual message rather than a tidied-up lie.
 */
export const tidyPhone = (raw) => {
  if (raw == null) return { value: raw, changed: false };
  const original = String(raw);
  const trimmed = original.trim();
  if (!trimmed) return { value: trimmed, changed: false };

  // Spaces, dashes, brackets, dots and non-breaking spaces are how the number
  // is laid out for a human to read, never part of which number it is.
  let digits = trimmed.replace(/[\s\u00a0().\-–—]/g, "");

  // A country code, written any of the three ways, means the same leading 0.
  if (digits.startsWith("+92")) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith("0092")) digits = `0${digits.slice(4)}`;
  else if (/^92\d{10}$/.test(digits)) digits = `0${digits.slice(2)}`;

  // A mobile written without its leading zero — "3001234567" — is ten digits
  // starting 3, which no other Pakistani format is.
  if (/^3\d{9}$/.test(digits)) digits = `0${digits}`;

  return { value: digits, changed: digits !== trimmed };
};

/**
 * A date, read the way the file wrote it.
 *
 * Returns `{ value, form }` where value is `YYYY-MM-DD` or null, and form
 * names how it was read so the caller can report it. `assumedDayFirst` is the
 * one reading that was a judgement rather than a certainty.
 *
 * Day-first is the convention here, and it is Excel's own output on a machine
 * set to Pakistan, so a file of `15/06/2014` is not a file of American dates.
 * Where the file settles it — a number above twelve in either position — the
 * file wins over the convention.
 */
export const readDate = (raw) => {
  if (raw == null) return { value: null, form: "blank" };
  const text = String(raw).trim();
  if (!text) return { value: null, form: "blank" };

  /** Builds the date, or null where those numbers are not a real day. */
  const build = (y, m, d, form) => {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const at = new Date(Date.UTC(y, m - 1, d));
    // Rejects the 31st of February: JS rolls it into March, so a date that
    // comes back as a different day was never that day.
    if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
    return { value: at.toISOString().slice(0, 10), form };
  };

  // Already the shape the API stores.
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return build(+iso[1], +iso[2], +iso[3], "iso") ?? { value: null, form: "invalid" };

  // Year first with slashes or dots — unambiguous, since the year gives itself away.
  const yearFirst = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (yearFirst) {
    return build(+yearFirst[1], +yearFirst[2], +yearFirst[3], "yearFirst") ?? { value: null, form: "invalid" };
  }

  // A named month settles it outright: "15-Jun-2014", "15 June 2014".
  const named = text.match(/^(\d{1,2})[\s/.-]+([A-Za-z]+)[\s/.-]+(\d{4})$/);
  if (named) {
    const m = MONTHS.get(named[2].toLowerCase());
    if (!m) return { value: null, form: "invalid" };
    return build(+named[3], m, +named[1], "namedMonth") ?? { value: null, form: "invalid" };
  }
  const namedFirst = text.match(/^([A-Za-z]+)[\s/.-]+(\d{1,2}),?[\s/.-]+(\d{4})$/);
  if (namedFirst) {
    const m = MONTHS.get(namedFirst[1].toLowerCase());
    if (!m) return { value: null, form: "invalid" };
    return build(+namedFirst[3], m, +namedFirst[2], "namedMonth") ?? { value: null, form: "invalid" };
  }

  // Two numbers then a year. Which is the day is the only real question here.
  const pair = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (pair) {
    const a = +pair[1];
    const b = +pair[2];
    const year = +pair[3];
    // Above twelve, a number can only be a day, whatever the convention is.
    if (a > 12 && b <= 12) return build(year, b, a, "dayFirst") ?? { value: null, form: "invalid" };
    if (b > 12 && a <= 12) return build(year, a, b, "monthFirst") ?? { value: null, form: "invalid" };
    if (a > 12 && b > 12) return { value: null, form: "invalid" };
    // Both could be either. Day first, and the caller says so out loud.
    return build(year, b, a, "assumedDayFirst") ?? { value: null, form: "invalid" };
  }

  /**
   * A bare number is Excel's own date: days since 1899-12-30, which is what a
   * column lands as when the export forgot it was a date. Bounded to dates a
   * person could have been born on, so a roll number in the wrong column
   * stays an error instead of becoming 1952.
   */
  const serial = text.match(/^(\d{4,5})$/);
  if (serial) {
    const days = +serial[1];
    if (days >= 3653 && days <= 55153) {
      const at = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
      return { value: at.toISOString().slice(0, 10), form: "excelSerial" };
    }
    return { value: null, form: "invalid" };
  }

  return { value: null, form: "invalid" };
};

/**
 * One line a head teacher can check, from the counts the import gathered.
 *
 * Silence here would be the thing this file is meant to avoid: the point is
 * not only that the file imported, but that the school can see how it was
 * read. Returns null when nothing needed tidying, so a clean file says
 * nothing.
 */
export const describeTidying = ({ phones = 0, dates = 0, assumedDayFirst = 0 } = {}) => {
  const parts = [];
  if (phones) parts.push(`tidied ${phones} phone ${phones === 1 ? "number" : "numbers"}`);
  if (dates) parts.push(`read ${dates} ${dates === 1 ? "date" : "dates"} from the file's own format`);
  if (!parts.length) return null;

  let line = `Imported as written: ${parts.join(", ")}.`;
  if (assumedDayFirst) {
    line +=
      ` ${assumedDayFirst} of those could have been read either way` +
      ` and ${assumedDayFirst === 1 ? "was" : "were"} taken as day/month/year` +
      ` — worth a glance at those birthdays.`;
  }
  return line;
};
