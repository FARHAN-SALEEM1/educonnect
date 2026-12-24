/**
 * Every phrase the app asks for in Urdu, does the table actually have it?
 *
 * A missing key is not an error anywhere: `t` hands the English back and the
 * screen renders, so a guardian reading an otherwise Urdu page finds one line
 * in English and nobody is told. That is exactly the failure this app already
 * had at the whole-product level, and it is the kind that survives review.
 *
 *     node scripts/check-i18n.mjs
 *
 * Exits non-zero and names every key that is asked for and not translated.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const DICT = path.join(ROOT, "src", "i18n.ts");
const EOL = fs.readFileSync(DICT, "utf8").includes("\r\n") ? "\r\n" : "\n";

const sources = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/node_modules|\.expo|scripts/.test(full)) walk(full);
    } else if (/\.tsx?$/.test(full) && full !== DICT) {
      sources.push(full);
    }
  }
})(ROOT);

/**
 * The table's own keys, quoted or bare, as the object literal writes them.
 *
 * Read from inside `UR` and nowhere else. This used to scan the whole file
 * for any line indented two spaces, which counted `store`'s members as
 * translations and — the reason it changed — blessed a batch of keys that
 * had been appended into the body of `useLang` instead of the table. The
 * file did not even compile, and this check still said every phrase was
 * translated. A positional scan cannot tell a dictionary entry from a line
 * that merely looks like one.
 */
const dict = fs.readFileSync(DICT, "utf8");
const opens = dict.indexOf("const UR");
const from = dict.indexOf("{", opens);
const to = dict.indexOf(`${EOL}};`, from);
if (opens === -1 || to === -1) {
  console.error("i18n: could not find the UR table in src/i18n.ts");
  process.exit(1);
}
const table = dict.slice(from, to);
const known = new Set();
for (const m of table.matchAll(/^ {2}(?:"((?:[^"\\]|\\.)*)"|([A-Za-z][A-Za-z0-9_]*)):\s/gm)) {
  known.add(m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2]);
}

/**
 * Only string literals are checked. `t(status)` and the like are passed a
 * value from the API and cannot be read here; those are covered by keeping
 * the API's own spellings in the table — PAID, Monday, NEEDS ATTENTION.
 */
const used = new Map();
for (const file of sources) {
  const src = fs.readFileSync(file, "utf8");
  for (const m of src.matchAll(/\bt[nv]?\(\s*"((?:[^"\\]|\\.)*)"/g)) {
    const key = JSON.parse(`"${m[1]}"`);
    if (!used.has(key)) used.set(key, path.relative(ROOT, file).replace(/\\/g, "/"));
  }
  // A phrase chosen by a ternary inside the call, e.g. plural forms.
  for (const m of src.matchAll(/\bt[nv]?\(\s*[\s\S]{0,200}?\?\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    for (const raw of [m[1], m[2]]) {
      const key = JSON.parse(`"${raw}"`);
      if (!used.has(key)) used.set(key, path.relative(ROOT, file).replace(/\\/g, "/"));
    }
  }
}

/**
 * Words the screens pass through `t` without ever writing them down.
 *
 * `t(status)`, `t(d.day)`, `t(aiScoreLabel(score))` — the value arrives from
 * the API or from a helper, so scanning the source finds nothing and a gap
 * here is invisible until a guardian hits it. "NO MARKS RECORDED YET" sat in
 * English on the dashboard for exactly this reason, in a card that was
 * otherwise entirely Urdu. Each list is the full set its producer can return;
 * when a producer gains a value, it belongs here too.
 */
const DYNAMIC = {
  "attendance status (src/theme.ts, the register)": ["present", "absent", "late", "leave"],
  "invoice status (FeeStatus in schema.prisma)": ["PENDING", "PAID", "OVERDUE", "WAIVED"],
  "notice category (NoticeCategory in schema.prisma)": [
    "ACADEMIC", "EVENT", "FINANCE", "GENERAL", "URGENT",
  ],
  "weekday (DAYS in timetable.controller.js)": [
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  ],
  "standing (aiScoreLabel in src/insight.ts)": [
    "No marks recorded yet", "Excellent", "On track", "Needs support", "At risk",
  ],
  "severity (severityLabel in src/insight.ts)": ["NEEDS ATTENTION", "WATCH", "INFO"],
  "the reader's own role (ROLE_LABEL in src/screens/Profile.tsx)": ["Parent"],
  "the default exam terms (DEFAULT_TERMS in backend term.service.js)": ["First Term", "Mid Term", "Final Term"],
};
for (const [source, words] of Object.entries(DYNAMIC)) {
  for (const word of words) if (!used.has(word)) used.set(word, source);
}

const missing = [...used].filter(([key]) => !known.has(key));

console.log(`i18n: ${known.size} translated, ${used.size} asked for by name`);
if (missing.length === 0) {
  console.log("i18n: every phrase the screens ask for is translated");
  process.exit(0);
}
console.error(`\ni18n: ${missing.length} asked for and NOT translated:`);
for (const [key, file] of missing) console.error(`  ${JSON.stringify(key)}  ${file}`);
process.exit(1);
