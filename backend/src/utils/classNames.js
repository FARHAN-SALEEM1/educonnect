/**
 * A class is two strings on the student — `grade` and `section`. There is no
 * class id to get wrong, so the spelling *is* the identity: "grade 8" and
 * "Grade 8" are two different classes, and a child filed under the wrong one is
 * missing from the register, missing from the timetable, and left behind at
 * promotion, with nothing anywhere reporting it.
 *
 * These back the CSV import's near-miss check, and only that. The rule was also
 * tried on `POST /api/students` and taken back out: the seeded school already
 * holds one hand-typed "grade 8", and with the rule in place every later
 * attempt to add a "Grade 8" student there was refused. The check cannot tell
 * which of two spellings is the mistake, so on a single child it would punish
 * whoever is cleaning up rather than whoever made the mess. On a bulk import it
 * still earns its place — that path is all-or-nothing, the admin sees the
 * problem before anything is written, and one wrong column misfiles a whole
 * year group. `tests/import.test.js` pins both halves of that decision.
 */

/**
 * Case- and spacing-insensitive key, for spotting the near-miss.
 *
 * The first version of this shipped as `/s+/g` — a lost backslash, so it
 * replaced the letter "s" rather than whitespace, and "Class A" became
 * "cla  a". Nothing caught it, because a difference of case alone is mangled
 * identically on both sides and still matches. Whitespace is the case that
 * tells the two apart, and it is now covered by a test.
 */
export const loose = (v) => v.trim().toLowerCase().replace(/\s+/g, " ");

/** The spellings in use, indexed both exactly and loosely. */
export const spellings = (values) => {
  const used = new Set();
  const byLooseKey = new Map();
  for (const v of values) {
    if (!v) continue;
    used.add(v);
    if (!byLooseKey.has(loose(v))) byLooseKey.set(loose(v), v);
  }
  return { used, byLooseKey };
};

/**
 * The complaint about one field, or null when there is nothing to say.
 *
 * Deliberately narrow. Only a spelling the school already writes another way is
 * refused:
 *
 *     "grade 8"   while "Grade 8" exists   → refused, naming the existing one
 *     "Grade 11"  never seen before        → allowed; adding a class is normal
 *     "Grade 8"   already in use           → allowed, even if "grade 8" also
 *                                            exists somewhere already
 *
 * That last case matters: a school that has ended up with both must not find
 * itself unable to add to either.
 */
export const spellingProblem = (label, value, known) => {
  if (!value || known.used.has(value)) return null;
  const already = known.byLooseKey.get(loose(value));
  if (!already) return null;
  return (
    `${label} "${value}" is written "${already}" everywhere else in this ` +
    `school — a class is matched on the exact text, so this would make a ` +
    `second one`
  );
};

/**
 * The same class, written the handful of ways a Pakistani school writes it.
 *
 * `loose` catches case and spacing, which is the near-miss within one habit.
 * This catches the other kind: a roster that calls the same room "Grade 5" in
 * one column, "Class 5" in another and plain "5" in a third. All three are
 * ordinary in a register here, and any one of them used throughout is fine —
 * it is the mixing that quietly makes three classes out of one.
 *
 * Only a leading word that means "year group" is dropped, and only when
 * something follows it. "Nursery", "KG" and "Prep" are names in their own
 * right and come back unchanged, so they can never be folded into each other.
 */
export const classFamily = (v) => {
  if (!v) return "";
  const base = loose(v).replace(/^(grades?|classes|class|standards?|std\.?)\s+(?=.)/, "");
  // Leading zeroes are a spreadsheet's doing, not a different class.
  return base.replace(/^0+(?=\d)/, "");
};

/**
 * Every class the file spells more than one way, with each spelling's count.
 *
 * The existing near-miss check compares a row against the spellings the school
 * already uses, which says nothing at all about the first file a school ever
 * sends: an empty school has no spellings, so a roster mixing eight of them
 * imported eight separate year groups and broke every register, rank and
 * promotion that followed, silently. The file is itself a source of spellings,
 * and a file that cannot agree with itself is the one case where neither the
 * school's habit nor a guess can decide which spelling is the mistake.
 *
 * Returns `[{ spellings: [{ value, rows }], total }]`, busiest first, or an
 * empty array when the file is consistent.
 */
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

/** The clash as a sentence an admin can act on. */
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
