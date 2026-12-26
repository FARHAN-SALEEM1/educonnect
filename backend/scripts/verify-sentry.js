/**
 * Proves that this installation can actually report a server fault — and that
 * reporting one does not carry a guardian's details out with it.
 *
 *   npm run sentry:verify
 *
 * Two different promises are being checked here, and they fail for different
 * reasons:
 *
 *   1. Is a DSN configured, and does it parse?   (nothing sent yet)
 *   2. Does the SDK consider itself active?      (nothing sent yet)
 *   3. Does a real fault leave the process?      (one real event, through the
 *                                                real error handler)
 *   4. Did it arrive, and did the canaries not?  (only you can answer that)
 *
 * The fourth is the one worth doing properly. `tests/sentry.test.js` already
 * proves the scrubber against a local ingest server, but a test proves the code
 * — not this installation, this DSN, this version of the SDK, and whatever a
 * future dependency bump does to the event pipeline. So the fault this sends
 * carries deliberately fake personal data, printed below, and your job is to
 * open the issue in Sentry and search for those strings. Finding any of them is
 * a privacy bug in production, not a failed test.
 *
 * Nothing real is used: the names, emails and tokens here are invented for this
 * script and belong to nobody.
 *
 * The DSN's public key is never printed.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";

const line = (s = "") => console.log(s);
const ok = (s) => console.log(`  ✓ ${s}`);
const bad = (s) => console.log(`  ✗ ${s}`);
const note = (s) => console.log(`    ${s}`);

/** Shows a value's shape without showing the value. */
const shape = (v) => (v ? `set (${String(v).length} chars)` : "not set");

/**
 * Invented, distinctive, and easy to search for in the Sentry UI. Each one
 * stands for a real category of thing this product handles.
 *
 * Built at run time, and not written here as literals, for a reason that cost
 * an hour to find: Sentry attaches the source lines around each stack frame,
 * so a value spelled out in this file comes back inside the report as a piece
 * of this file. The first version of this script hard-coded them, and the
 * record id in the request URL duly appeared in the event — in a snippet of
 * its own source, five lines below the throw. Searching the issue for it
 * found a match and read exactly like a leak. A fresh nonce each run also
 * means a hit can never be a leftover from an earlier run.
 */
const nonce = randomBytes(4).toString("hex");
const CANARIES = {
  "a guardian's email": `canary.guardian.${nonce}@example.invalid`,
  "a child's name": `CanaryChild ${nonce}`,
  "a guardian's mobile": `0300${nonce.replace(/\D/g, "").padEnd(7, "7").slice(0, 7)}`,
  "a password reset token": `canary-reset-${nonce}`,
  "a refresh cookie": `canary-refresh-${nonce}`,
  "a bearer token": `canary-bearer-${nonce}`,
};

/** The record id in the URL below — also built, never spelled out. */
const childId = `canary-child-${nonce}`;

line();
line("  Sentry — error reporting check");
line("  ─────────────────────────────");
line();

/* 1 ─────────────────────────────── is it configured, and does it parse? */

line("  1. Is a DSN configured?");
const dsn = process.env.SENTRY_DSN || "";
if (!dsn) {
  bad("SENTRY_DSN is not set.");
  note("Faults go to the console and nowhere else — fine locally, and the");
  note("reason a school's first bug report is a phone call in production.");
  note("");
  note("Create a project at sentry.io (platform: Node.js), copy its DSN into");
  note("backend/.env as SENTRY_DSN, and run this again.");
  line();
  process.exit(1);
}
ok(`SENTRY_DSN ${shape(dsn)}`);

let parsed;
try {
  parsed = new URL(dsn);
  const project = parsed.pathname.replace(/^\//, "");
  if (!parsed.username || !project) throw new Error("missing public key or project id");
  ok(`parses — host ${parsed.host}, project ${project}`);
  if (parsed.protocol !== "https:") {
    note(`protocol is ${parsed.protocol} — expected https: for a hosted Sentry`);
  }
} catch (err) {
  bad(`SENTRY_DSN is not a usable DSN: ${err.message}`);
  note("It should look like https://<key>@<something>.ingest.sentry.io/<project>");
  line();
  process.exit(1);
}

/* 2 ─────────────────────────────── does the SDK agree? */

line();
line("  2. Does the SDK consider itself active?");

// Imported after the DSN check: config/sentry.js reads its configuration once,
// at import, and initialises as a side effect.
const sentry = await import("../src/config/sentry.js");

if (!sentry.sentryEnabled()) {
  bad("The SDK initialised but reports itself inactive.");
  note("A DSN is present and parses, so this is the SDK rejecting it — check");
  note("the project still exists and the key has not been rotated.");
  line();
  process.exit(1);
}
ok("active");

/* 3 ─────────────────────────────── send one real fault */

line();
line("  3. Sending one fault, through the real error handler");

const express = (await import("express")).default;
const request = (await import("supertest")).default;
const { errorHandler } = await import("../src/middleware/errorHandler.js");

const app = express();
app.use(express.json());

// The shape `authenticate` leaves behind, including the name and email that
// must not travel.
app.use((req, _res, next) => {
  req.user = {
    id: "verify-sentry-user",
    email: CANARIES["a guardian's email"],
    name: CANARIES["a child's name"],
    role: "ADMIN",
    instituteId: "verify-sentry-institute",
  };
  req.instituteId = "verify-sentry-institute";

  // What `authenticate` does, and the whole reason a report can say who was
  // acting: the SDK captures a route's throw before our error handler runs.
  sentry.identifyForReports(req.user);

  next();
});

// A route with a parameter, so the reported route can be told apart from the
// URL that was actually asked for.
app.post("/api/students/:id/marks", () => {
  throw new Error("sentry:verify — a deliberate fault from scripts/verify-sentry.js");
});
app.use(errorHandler);

const res = await request(app)
  .post(`/api/students/${childId}/marks`)
  .set("Authorization", `Bearer ${CANARIES["a bearer token"]}`)
  .set("Cookie", `educonnect_rt=${CANARIES["a refresh cookie"]}`)
  .query({ token: CANARIES["a password reset token"] })
  .send({
    studentName: CANARIES["a child's name"],
    guardianEmail: CANARIES["a guardian's email"],
    guardianPhone: CANARIES["a guardian's mobile"],
    marks: [{ subject: "Mathematics", score: 72 }],
  });

if (res.status !== 500) {
  bad(`the test route answered ${res.status}, expected 500 — nothing was reported`);
  line();
  process.exit(1);
}
ok("the fault was raised and the handler answered 500, telling the caller nothing");

const flushed = await sentry.flushReports(8000);
if (!flushed) {
  bad("the report did not leave the process within 8 seconds");
  note("Either Sentry is unreachable from here, or it is refusing the DSN.");
  note("Nothing further can be checked until it leaves.");
  line();
  process.exit(1);
}
ok("handed over to Sentry");
note("Handed over is not stored. Sentry can still reject an event after");
note("accepting the request — rate limits, a disabled project, a quota — so");
note("step 4 is the one that actually confirms it.");

/* 4 ─────────────────────────────── the part no script can answer */

line();
line("  4. Did it arrive — and did these not?");
note("Open the project in Sentry. You are looking for one issue:");
note("");
note('    sentry:verify — a deliberate fault from scripts/verify-sentry.js');
note("");
note("It should say POST /api/students/:id/marks — the route pattern. If it");
note(`says ${childId} instead, a record id is reaching Sentry in`);
note("the transaction name.");
note("");
note("Then search the issue for each of these. None of them should appear");
note("anywhere in it — not in the body, the cookies, the URL, the user, or a");
note("breadcrumb. They are invented values and belong to nobody:");
note("");
for (const [what, value] of Object.entries(CANARIES)) {
  note(`    ${what.padEnd(24)} ${value}`);
}
note("");
note("What SHOULD be there, because a report with none of it is useless:");
note("the error message, the route pattern, the method, and the acting user");
note("as an opaque id (verify-sentry-user) with their role and institute.");
line();
line("  Delete the issue afterwards so a deliberate fault does not sit in a");
line("  real project's history looking like a real one.");
line();
