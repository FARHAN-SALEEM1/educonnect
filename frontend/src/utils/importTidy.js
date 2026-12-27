/**
 * How the import reads a roster — the browser's copy.
 *
 * ⚠ This mirrors `backend/src/utils/importTidy.js` and
 * `backend/src/utils/classNames.js`. The server decides; this exists so the
 * preview in the import modal agrees with it.
 *
 * There is no shared package between the two deployables — `utils/validate.js`
 * is already the browser's copy of `validators/common.js` for the same reason —
 * so the guarantee that these two agree is a case table, pinned by a test on
 * each side. `tests/import-tidy.test.js` here and `tests/import-tidy.test.js`
 * there cover the same values deliberately. Change one, change both.
 *
 * Why this is needed at all: the modal's checks are a preview rather than a
 * gate, but a preview that paints four hundred rows red is a gate in practice —
 * nobody presses Import past it. Before this, the preview applied the single-
 * field rules to a whole spreadsheet and flagged every `0300-1234567` and
 * `15/06/2014` in it, which is most of a real file.
 */

const MONTHS = new Map([
  ["jan", 1], ["january", 1], ["feb", 2], ["february", 2],
  ["mar", 3], ["march", 3], ["apr", 4], ["april", 4],
  ["may", 5], ["jun", 6], ["june", 6], ["jul", 7], ["july", 7],
  ["aug", 8], ["august", 8], ["sep", 9], ["sept", 9], ["september", 9],
  ["oct", 10], ["october", 10], ["nov", 11], ["november", 11],
  ["dec", 12], ["december", 12],
]);

/** A Pakistani mobile, however the register wrote it. */
export const tidyPhone = (raw) => {
  if (raw == null) return { value: raw, changed: false };
  const trimmed = String(raw).trim();
  if (!trimmed) return { value: trimmed, changed: false };

  let digits = trimmed.replace(/[\s\u00a0().\-–—]/g, "");
  if (digits.startsWith("+92")) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith("0092")) digits = `0${digits.slice(4)}`;
  else if (/^92\d{10}$/.test(digits)) digits = `0${digits.slice(2)}`;
  if (/^3\d{9}$/.test(digits)) digits = `0${digits}`;

  return { value: digits, changed: digits !== trimmed };
};

/** A date, read the way the file wrote it. `YYYY-MM-DD`, or null. */
export const readDate = (raw) => {
  if (raw == null) return { value: null, form: "blank" };
  const text = String(raw).trim();
  if (!text) return { value: null, form: "blank" };

  const build = (y, m, d, form) => {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const at = new Date(Date.UTC(y, m - 1, d));
    if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
    return { value: at.toISOString().slice(0, 10), form };
  };
  const invalid = { value: null, form: "invalid" };

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return build(+iso[1], +iso[2], +iso[3], "iso") ?? invalid;

  const yearFirst = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (yearFirst) return build(+yearFirst[1], +yearFirst[2], +yearFirst[3], "yearFirst") ?? invalid;

  const named = text.match(/^(\d{1,2})[\s/.-]+([A-Za-z]+)[\s/.-]+(\d{4})$/);
  if (named) {
    const m = MONTHS.get(named[2].toLowerCase());
    return m ? build(+named[3], m, +named[1], "namedMonth") ?? invalid : invalid;
  }
  const namedFirst = text.match(/^([A-Za-z]+)[\s/.-]+(\d{1,2}),?[\s/.-]+(\d{4})$/);
  if (namedFirst) {
    const m = MONTHS.get(namedFirst[1].toLowerCase());
    return m ? build(+namedFirst[3], m, +namedFirst[2], "namedMonth") ?? invalid : invalid;
  }

  const pair = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (pair) {
    const a = +pair[1];
    const b = +pair[2];
    const year = +pair[3];
    if (a > 12 && b <= 12) return build(year, b, a, "dayFirst") ?? invalid;
    if (b > 12 && a <= 12) return build(year, a, b, "monthFirst") ?? invalid;
    if (a > 12 && b > 12) return invalid;
    return build(year, b, a, "assumedDayFirst") ?? invalid;
  }

  const serial = text.match(/^(\d{4,5})$/);
  if (serial) {
    const days = +serial[1];
    if (days >= 3653 && days <= 55153) {
      return { value: new Date(Date.UTC(1899, 11, 30) + days * 86400000).toISOString().slice(0, 10), form: "excelSerial" };
    }
    return invalid;
  }

  return invalid;
};

/** Case- and spacing-insensitive, as the server's `loose` is. */
export const loose = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** The ways a register names one year group, folded together. */
export const classFamily = (v) => {
  if (!v) return "";
  return loose(v)
    .replace(/^(grades?|classes|class|standards?|std\.?)\s+(?=.)/, "")
    .replace(/^0+(?=\d)/, "");
};

/** Every class the file spells more than one way, busiest first. */
export const spellingClashes = (values) => {
  const byFamily = new Map();
  for (const raw of values) {
    const v = typeof raw === "string" ? raw.trim() : raw;
    if (!v) continue;
    const key = classFamily(v);
    if (!key) continue;
    const seen = byFamily.get(key) ?? new Map();
    seen.set(v, (seen.get(v) ?? 0) + 1);
    byFamily.set(key, seen);
  }
  return [...byFamily.values()]
    .filter((seen) => seen.size > 1)
    .map((seen) => {
      const spellings = [...seen.entries()]
        .map(([value, rows]) => ({ value, rows }))
        .sort((a, b) => b.rows - a.rows || a.value.localeCompare(b.value));
      return { spellings, total: spellings.reduce((n, s) => n + s.rows, 0) };
    })
    .sort((a, b) => b.total - a.total);
};

/**
 * Naming a spelling whose difference cannot be seen.
 *
 * "Grade  5" and "Grade 5" differ by one space, and HTML collapses it — so the
 * notice read `"Grade 5" on 2 rows ... and "Grade 5" on 1 row`, which is
 * nonsense to whoever has to act on it. Trimming already handles a space at
 * either end; this is the one that survives in the middle.
 */
const visible = (value) => (/\s{2,}/.test(value) ? `"${value}" (with a double space)` : `"${value}"`);

/** The clash as a sentence, worded as the server words it. */
export const describeClash = (label, { spellings }) => {
  const list = spellings.map((s) => `${visible(s.value)} on ${s.rows} ${s.rows === 1 ? "row" : "rows"}`);
  const last = list.pop();
  return (
    `${label} is written ${spellings.length} ways in this file — ` +
    `${list.join(", ")} and ${last}. A class is matched on the exact text, so ` +
    `this would make ${spellings.length} classes out of one. Pick one spelling ` +
    `and send the file again.`
  );
};
