/**
 * Proves the reporting pipeline keeps its privacy promise — without Sentry.
 *
 *   npm run sentry:selfcheck
 *
 * There are three layers of check here and this is the middle one.
 *
 *   tests/sentry.test.js   proves the scrubber, against our own code
 *   this                   proves the real SDK's real event, end to end
 *   npm run sentry:verify  proves this installation and this DSN (needs a
 *                          person to read the dashboard afterwards)
 *
 * The gap this fills is the one `verify-sentry.js` names in its own header:
 * a unit test proves the code, not "this version of the SDK, and whatever a
 * future dependency bump does to the event pipeline". That worry is real —
 * the comments in `config/sentry.js` record two leaks that only a genuine
 * send revealed, one of them a setting whose name reads as though it already
 * covered the case. But the check it prescribes is a person opening Sentry
 * and searching by eye, which nobody will remember to redo after an upgrade.
 *
 * So this runs `verify-sentry.js` unchanged against a stand-in for Sentry's
 * ingest on localhost, keeps what the SDK actually posted, and searches that
 * payload for every canary the script invents. No account, no network, no
 * DSN — it runs in CI and on a laptop with no Sentry at all.
 *
 * What it cannot tell you is whether YOUR project receives anything. Only
 * `npm run sentry:verify` with a real DSN answers that.
 *
 * Exits non-zero if any canary is found or any useful field is missing.
 *
 * It was shown to fail, which is the only reason to trust it passing: with
 * `scrub` returning early, `dataCollection` left at the SDK's defaults and
 * `sendDefaultPii` on, this reports three leaks — the refresh cookie, the
 * record id in the URL, and `request.url` itself.
 *
 * Note what that exercise did NOT produce: the request body never reached
 * the event even with collection fully on, and Sentry's own default filter
 * replaced the query token with `[Filtered]`. So the canaries for the body
 * are watching a door that this SDK version happens to keep shut anyway.
 * They stay, because "happens to" is not a guarantee and a version bump is
 * exactly what this check exists to catch — but a green line next to them
 * is weaker evidence than a green line next to the cookie or the URL.
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { gunzipSync, inflateSync } from "node:zlib";

const BACKEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.SENTRY_SELFCHECK_PORT ?? 9777);

/* ── a stand-in for Sentry's ingest ──────────────────────────────────────
 * It answers like the real one so the SDK considers the event delivered,
 * and keeps the bytes so we can read what was in it.
 */
const posted = [];
const ingest = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    let raw = Buffer.concat(chunks);
    const encoding = req.headers["content-encoding"];
    try {
      if (encoding === "gzip") raw = gunzipSync(raw);
      else if (encoding === "deflate") raw = inflateSync(raw);
    } catch {
      // Keep the compressed bytes rather than nothing: a canary that
      // survives compression is still a canary we would want to see.
    }
    posted.push(raw.toString("utf8"));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: "0".repeat(32) }));
  });
});
await new Promise((ready) => ingest.listen(PORT, ready));

/* ── run the real script against it ──────────────────────────────────── */
const run = await new Promise((done) => {
  let output = "";
  const child = spawn(process.execPath, ["scripts/verify-sentry.js"], {
    cwd: BACKEND,
    env: {
      ...process.env,
      SENTRY_DSN: `http://${"a1b2c3d4".repeat(4)}@localhost:${PORT}/1`,
      SENTRY_ENVIRONMENT: "selfcheck",
      SENTRY_TRACES_SAMPLE_RATE: "0",
    },
  });
  child.stdout.on("data", (d) => { output += d; });
  child.stderr.on("data", (d) => { output += d; });
  child.on("close", (code) => done({ code, output }));
});
ingest.close();

const say = (s = "") => console.log(s);
say();
say("  Sentry — pipeline self-check (no account needed)");
say("  ───────────────────────────────────────────────");
say(run.output.split("\n").filter((l) => /[✓✗]/.test(l)).map((l) => `  ${l.trim()}`).join("\n"));

if (run.code !== 0) {
  say(`\n  ✗ verify-sentry.js exited ${run.code}`);
  say(run.output.split("\n").slice(-12).join("\n"));
  process.exit(1);
}

const payload = posted.join("\n");
say(`\n  ${posted.length} request(s) reached the ingest, ${payload.length} bytes`);
if (!payload) {
  say("  ✗ nothing was sent — the SDK did not deliver the event");
  process.exit(1);
}

/* ── the step the script says only a person can do ───────────────────────
 * The canaries carry a fresh nonce each run, so they are rebuilt from the
 * one value the script prints rather than scraped from its layout.
 */
const nonce = (run.output.match(/says canary-child-(\w+) instead/) ?? [])[1];
if (!nonce) {
  say("  ✗ could not read this run's nonce from the script's output");
  say("    verify-sentry.js step 4 may have changed — this check reads it.");
  process.exit(1);
}

const canaries = {
  "a guardian's email": `canary.guardian.${nonce}@example.invalid`,
  "a child's name": `CanaryChild ${nonce}`,
  "a guardian's mobile": `0300${nonce.replace(/\D/g, "").padEnd(7, "7").slice(0, 7)}`,
  "a password reset token": `canary-reset-${nonce}`,
  "a refresh cookie": `canary-refresh-${nonce}`,
  "a bearer token": `canary-bearer-${nonce}`,
  "the record id in the URL": `canary-child-${nonce}`,
  // Without the nonce too: a truncated or re-encoded leak still counts.
  "the name, nonce aside": "CanaryChild",
};

say("\n  None of these may appear in what was sent:");
let leaked = 0;
for (const [what, value] of Object.entries(canaries)) {
  const found = payload.includes(value);
  if (found) leaked += 1;
  say(`  ${found ? "✗ LEAKED " : "✓ absent "} ${what.padEnd(24)} ${value}`);
}

/* A report with none of this is not worth sending, so losing it is a
 * failure in the other direction — and a plausible one, since the easy way
 * to stop a leak is to stop sending. */
const needed = {
  "the error message": "a deliberate fault from",
  "the route pattern, not the URL": "POST /api/students/:id/marks",
  "the acting user, as an opaque id": "verify-sentry-user",
  "their role": "ADMIN",
  "their institute": "verify-sentry-institute",
};
say("\n  All of these must appear, or the report is useless:");
let missing = 0;
for (const [what, needle] of Object.entries(needed)) {
  const found = payload.includes(needle);
  if (!found) missing += 1;
  say(`  ${found ? "✓ present" : "✗ MISSING"} ${what}`);
}

const url = payload.match(/"url":"([^"]*)"/);
say(`\n  ${url ? `✗ request.url survived — ${url[1]}` : "✓ request.url is not in the event"}`);

const failed = leaked + missing + (url ? 1 : 0);
say(failed ? `\n  ✗ ${failed} problem(s)` : "\n  ✓ the pipeline keeps its promise");
say();
process.exit(failed ? 1 : 0);
