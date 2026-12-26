/**
 * Takes a compressed logical backup with `pg_dump`.
 *
 *   npm run db:backup            → ./backups/educonnect-<timestamp>.dump
 *   npm run db:backup -- /path   → writes there instead
 *
 * `pg_dump` only reads, so this is safe to run against production — and it is
 * the thing to run before any migration or risky change.
 *
 * This is a *supplement* to the host's own backups, not a replacement: a dump
 * on the same laptop as the database protects against a bad migration, not a
 * lost account or a deleted project. See DEPLOYMENT.md § Backups for the
 * point-in-time recovery that has to be switched on at the provider.
 *
 * Written to be run unattended, which asks three things of it beyond taking
 * the dump:
 *
 *   - the dump is *read back* before it is called a backup. A file of the
 *     right size that pg_restore cannot open is the nightmare case, and this
 *     project has already produced exactly one of those: a 0-byte dump sat in
 *     backups/ for months between two healthy ones, and nothing noticed.
 *   - every run appends a line to backups/backup-log.txt, because nobody is
 *     watching the console at 2am and a silent failure is the same as no
 *     backup at all.
 *   - old dumps are pruned only when BACKUP_KEEP says how many to keep.
 *     Deleting is not a default: somebody running this by hand to get a
 *     safety copy before a migration should not lose their history for it.
 */
import { spawn } from "node:child_process";
import { mkdirSync, existsSync, statSync, readdirSync, unlinkSync, appendFileSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { findPgTool } from "./lib/pg-tools.js";

dotenv.config();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("\n  ✖ DATABASE_URL is not set — nothing to back up.\n");
  process.exit(1);
}

/** Platform newline, so the log file opens cleanly in Notepad as well. */
const EOL = process.platform === "win32" ? "\r\n" : "\n";

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const target =
  process.argv[2] ?? path.join(process.cwd(), "backups", `educonnect-${stamp}.dump`);

mkdirSync(path.dirname(target), { recursive: true });

/** The database being dumped, with the password removed before printing. */
const describe = () => {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
};

/**
 * Prisma's connection string carries options libpq has never heard of, and
 * pg_dump rejects the whole URI rather than ignoring them — `invalid URI query
 * parameter: "schema"`. So they are stripped, and `schema` is translated into
 * the flag pg_dump actually wants.
 */
const PRISMA_ONLY = new Set([
  "schema", "connection_limit", "pool_timeout", "pgbouncer",
  "socket_timeout", "statement_cache_size",
]);

const dumpTarget = () => {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    // Not a URL we can clean — hand it over untouched and let pg_dump judge.
    return { connection: url, extraArgs: [] };
  }

  const extraArgs = [];
  const schema = parsed.searchParams.get("schema");
  if (schema) extraArgs.push(`--schema=${schema}`);

  for (const key of [...parsed.searchParams.keys()]) {
    if (PRISMA_ONLY.has(key)) parsed.searchParams.delete(key);
  }

  return { connection: parsed.toString(), extraArgs };
};


/** Dumps this script writes, and only those — never a stray file in the folder. */
const DUMP_NAME = /^educonnect-\d{4}-\d{2}-\d{2}T[\d-]+\.dump$/;

/**
 * One line per run, appended beside the dumps.
 *
 * A scheduled task writes its output nowhere anybody reads. Without this, a
 * backup that has been failing since Tuesday looks exactly like one that ran
 * perfectly, right up until somebody needs it.
 */
const note = (outcome) => {
  try {
    appendFileSync(
      path.join(path.dirname(target), "backup-log.txt"),
      `${new Date().toISOString()}  ${outcome}${EOL}`
    );
  } catch {
    // A backup that worked must not be reported as failed because the log
    // could not be written.
  }
};

/** Fail loudly, and leave a trace that the run failed. */
const fail = (message, code = 1) => {
  note(`FAILED  ${message}`);
  console.error(`${EOL}  ✖ ${message}${EOL}`);
  process.exit(code);
};

/**
 * Reads the dump back with `pg_restore --list`.
 *
 * Size is not readability. A 0-byte dump sat in this project's backups/ for
 * months between two healthy ones — `pg_restore --list` answers "input file is
 * too short" for it in under a second, and nothing ever asked. This does not
 * prove the data restores, which is what `npm run db:restore-check` is for; it
 * proves the file is a dump at all, which is the cheap half and catches the
 * failure that actually happened here.
 */
const readableDump = (file) =>
  new Promise((resolve) => {
    const pgRestore = findPgTool("pg_restore");
    if (!pgRestore) return resolve({ ok: null, why: "pg_restore not found — dump left unverified" });

    const probe = spawn(pgRestore, ["--list", file], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    probe.stderr.on("data", (d) => (err += d));
    probe.on("error", (e) => resolve({ ok: null, why: `pg_restore could not be started: ${e.code ?? e.message}` }));
    probe.on("exit", (code) =>
      resolve(code === 0 ? { ok: true } : { ok: false, why: err.trim().split(EOL)[0]?.slice(0, 200) || `pg_restore exited ${code}` })
    );
  });

/**
 * Keeps the newest `keep` dumps and deletes the rest.
 *
 * Only when BACKUP_KEEP is set, only in the default folder, only files this
 * script named, and only after the new dump has been read back — a prune that
 * runs after a failed backup is how a schedule quietly eats a history and
 * leaves nothing behind it.
 */
const prune = (keep) => {
  const dir = path.dirname(target);
  const dumps = readdirSync(dir)
    .filter((f) => DUMP_NAME.test(f))
    .map((f) => ({ f, at: statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at);

  const doomed = dumps.slice(keep).filter(({ f }) => path.join(dir, f) !== target);
  if (!doomed.length) {
    console.log(`    ${dumps.length} kept, none to remove (BACKUP_KEEP=${keep}).`);
    return 0;
  }

  for (const { f } of doomed) unlinkSync(path.join(dir, f));
  console.log(`    Removed ${doomed.length} older than the newest ${keep}.`);
  return doomed.length;
};
console.log(`\n  Backing up ${describe()}`);
console.log(`  → ${target}\n`);

/**
 * `--format=custom` because it restores with pg_restore, which can do a
 * selective or parallel restore; a plain SQL file cannot.
 */
const { connection, extraArgs } = dumpTarget();

/**
 * Located rather than assumed. The Windows installer does not put these on
 * PATH, so a machine with a healthy database could not take a backup — and a
 * backup procedure that depends on someone remembering to edit PATH is one
 * that works right up until the day it matters.
 */
const pgDump = findPgTool("pg_dump");

const child = spawn(
  pgDump ?? "pg_dump",
  ["--format=custom", "--no-owner", "--no-privileges", ...extraArgs, "--file", target, connection],
  { stdio: ["ignore", "inherit", "inherit"] }
);

child.on("error", (err) => {
  if (err.code === "ENOENT") {
    console.error(
      "  ✖ `pg_dump` could not be found.\n\n" +
        "    It ships with PostgreSQL. This looked on PATH and in the usual\n" +
        "    install locations and found neither, so PostgreSQL is either not\n" +
        "    installed here or somewhere unusual.\n\n" +
        "    Managed hosts can also take backups for you; DEPLOYMENT.md\n" +
        "    § Backups covers what to switch on.\n"
    );
  } else {
    console.error("  ✖ pg_dump failed to start:", err.message);
  }
  note(`FAILED  pg_dump could not start: ${err.code ?? err.message}`);
  process.exit(1);
});

child.on("exit", async (code) => {
  if (code !== 0) fail(`pg_dump exited with code ${code} — no usable backup was written.`, code ?? 1);

  const size = existsSync(target) ? statSync(target).size : 0;
  if (size === 0) fail("The dump file is empty — treat this as a failed backup.");

  const mb = (size / 1024 / 1024).toFixed(2);
  console.log(`\n  ✓ Wrote ${mb} MB.`);

  const check = await readableDump(target);
  if (check.ok === false) fail(`The dump cannot be read back: ${check.why}`);

  if (check.ok === null) {
    console.log(`  ! ${check.why}`);
    note(`UNVERIFIED  ${mb} MB  ${path.basename(target)}  — ${check.why}`);
  } else {
    console.log("  ✓ pg_restore can read it back.");
    note(`ok  ${mb} MB  ${path.basename(target)}`);
  }

  const keep = Number(process.env.BACKUP_KEEP);
  if (Number.isInteger(keep) && keep > 0) {
    if (process.argv[2]) {
      console.log("    BACKUP_KEEP ignored — pruning only runs in the default backups folder.");
    } else if (check.ok === true) {
      prune(keep);
    } else {
      console.log("    Not pruning: this dump was never verified, so nothing is being removed.");
    }
  }

  console.log("\n    Reading the file is not restoring it — `npm run db:restore-check`");
  console.log("    rehearses the real thing. DEPLOYMENT.md § Restoring has the drill.\n");
});
