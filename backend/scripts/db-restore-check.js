/**
 * Rehearses the restore, so "we have backups" becomes "we have backups that work".
 *
 *   npm run db:restore-check                 → dumps, restores, compares, cleans up
 *   npm run db:restore-check -- <file.dump>  → rehearses an existing dump instead
 *
 * A backup nobody has restored is a guess. This runs the drill from
 * DEPLOYMENT.md § Restoring end to end and answers the only question that
 * matters: does the dump come back as the same database?
 *
 *   1. Fingerprint the live database        (db-verify.js — read-only)
 *   2. Take a dump                          (pg_dump — read-only)
 *   3. Create a scratch database            (a fresh, uniquely named one)
 *   4. Restore into it                      (pg_restore)
 *   5. Fingerprint the scratch database     (the same db-verify.js)
 *   6. Compare, then drop the scratch
 *
 * **It never writes to the live database.** Everything it creates is a scratch
 * copy with a generated name, and step 6 removes it whether the rehearsal
 * passed or failed. If the name it generated somehow matched the live database
 * it refuses to run at all.
 *
 * `db-verify.js` is run as a child process rather than imported, because that
 * is the tool a person reaches for during an incident — rehearsing with it is
 * worth more than rehearsing with a private copy of its logic.
 *
 * ⚠ Take this while nothing is writing. The fingerprint is taken just before
 * the dump; a write in between would make an honest restore look wrong.
 */
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { databaseOf, findPgTool, libpqUrl } from "./lib/pg-tools.js";

dotenv.config();

const run = promisify(execFile);

/**
 * One statement against the maintenance database.
 *
 * `postgres` is the database every server has and the one thing it can never
 * be is the scratch copy being dropped, so a DROP issued from here cannot
 * pull the connection out from under itself. `$executeRawUnsafe` runs outside
 * a transaction, which CREATE/DROP DATABASE require.
 */
const maintenance = async (sql) => {
  const { PrismaClient } = await import("@prisma/client");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  admin.search = "";
  const client = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
  try {
    return await client.$executeRawUnsafe(sql);
  } finally {
    await client.$disconnect();
  }
};

/** Whether a database of this name exists right now. */
const databaseExists = async (name) => {
  const { PrismaClient } = await import("@prisma/client");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  admin.search = "";
  const client = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
  try {
    const rows = await client.$queryRawUnsafe(
      "SELECT datname FROM pg_database WHERE datname = $1",
      name
    );
    return rows.length > 0;
  } finally {
    await client.$disconnect();
  }
};
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(HERE, "..");

const line = (s = "") => console.log(s);
const ok = (s) => console.log(`  ✓ ${s}`);
const bad = (s) => console.log(`  ✗ ${s}`);

const url = process.env.DATABASE_URL;
if (!url) {
  bad("DATABASE_URL is not set — nothing to rehearse against.");
  process.exit(1);
}

const liveDb = databaseOf(url);
const scratchDb = `educonnect_restore_check_${Date.now()}`;

/** Nothing here may touch the real database. */
if (!liveDb || scratchDb === liveDb) {
  bad(`refusing to run: the scratch name matched the live database (${liveDb}).`);
  process.exit(1);
}

/**
 * Only the two tools that move data.
 *
 * Making and removing a database used to go through `createdb` and `dropdb`,
 * and on this machine `dropdb.exe` will not launch at all — `spawn UNKNOWN`,
 * three times out of three, while every other PostgreSQL binary in the same
 * folder runs. A security product refusing a program called "dropdb" is the
 * likely reason, and it is not a thing this script can fix or should depend
 * on. It left a full copy of the school's data sitting on the server after a
 * rehearsal that otherwise passed.
 *
 * `CREATE DATABASE` and `DROP DATABASE` are one statement each over the
 * connection the script already has, so they no longer need a binary. The
 * dump and the restore still do.
 */
const tools = {};
for (const name of ["pg_dump", "pg_restore"]) {
  const found = findPgTool(name);
  if (!found) {
    bad(`${name} could not be found — install the PostgreSQL client tools.`);
    process.exit(1);
  }
  tools[name] = found;
}

/** Runs db-verify.js against one database and returns its fingerprint. */
const fingerprint = async (target) => {
  const { stdout } = await run(process.execPath, ["scripts/db-verify.js"], {
    cwd: BACKEND,
    // dotenv leaves an already-present variable alone, so this wins over .env.
    env: { ...process.env, DATABASE_URL: target },
    maxBuffer: 8 * 1024 * 1024,
  });
  const match = stdout.match(/Fingerprint:\s*([0-9a-f]+)/i);
  const total = stdout.match(/TOTAL\s+(\d+)/);
  if (!match) throw new Error("db-verify.js printed no fingerprint");
  return { hash: match[1], rows: total ? Number(total[1]) : null };
};

const pg = (tool, args, extraEnv = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(tools[tool], args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...extraEnv },
    });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.stdout.on("data", () => {});

    /**
     * Say which tool, and where it was found.
     *
     * This used to reject with the raw error, and the whole of its message
     * is "spawn UNKNOWN" — no tool, no path, nothing but the step heading
     * above it. The first rehearsal on this machine failed in exactly that
     * way and the output could not say which of the four tools had not
     * started, or whether the restore itself was broken. During an incident
     * that is the difference between a glance and an investigation, and an
     * incident is the only time anybody reads this.
     *
     * UNKNOWN earns its own line. On Windows it means the program would not
     * start at all, which is a thing about the machine rather than about the
     * backup. It is not always a passing blip: `dropdb.exe` on this machine
     * fails this way every single time while every other PostgreSQL binary
     * beside it runs, which is why neither database is made or removed with
     * one any more. If a dump or restore hits it, the drill has proved
     * nothing either way — fix the launch, then run it again.
     */
    child.on("error", (e) =>
      reject(
        new Error(
          `${tool} could not be started (${tools[tool]}): ${e.code ?? e.message}` +
            (e.code === "UNKNOWN"
              ? " — on Windows this means the program would not start, often a" +
                " security tool refusing it. The restore is untested either way," +
                " so clear the block and run the drill again."
              : "")
        )
      )
    );
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${tool} exited ${code}: ${err.trim().slice(0, 400)}`))
    );
  });

/** The dump to rehearse: the one given, else the newest, else a fresh one. */
const chooseDump = async () => {
  const given = process.argv[2];
  if (given) {
    if (!existsSync(given)) throw new Error(`no such dump: ${given}`);
    return { file: given, fresh: false };
  }
  const dir = path.join(BACKEND, "backups");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `restore-check-${Date.now()}.dump`);
  await pg("pg_dump", [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--file",
    file,
    libpqUrl(url),
  ]);
  ownDump = file;
  return { file, fresh: true };
};

let created = false;
/** A dump this run made itself, to be removed again — a rehearsal is not a backup. */
let ownDump = null;

const cleanup = async () => {
  if (ownDump) {
    rmSync(ownDump, { force: true });
    ok("rehearsal dump removed — take real ones with npm run db:backup");
  }
  if (!created) return;

  /**
   * The scratch copy holds every child's name, marks, attendance and fees.
   * Leaving one behind is not untidiness — it is an unencrypted second copy
   * of the whole school, and a monthly drill would leave twelve a year.
   * So this does not merely ask for the drop, it checks it happened.
   */
  let why = null;
  try {
    // FORCE closes any connection still open on it, which a failed restore
    // can leave behind; without it the drop fails with "database is being
    // accessed by other users" and the copy survives.
    await maintenance(`DROP DATABASE IF EXISTS "${scratchDb}" WITH (FORCE)`);
  } catch (e) {
    why = e.message.split("\n")[0];
  }

  if (!(await databaseExists(scratchDb).catch(() => true))) {
    ok(`scratch database dropped (${scratchDb})`);
    return;
  }

  bad(`THE SCRATCH COPY IS STILL THERE — ${scratchDb}`);
  if (why) line(`    ${why}`);
  line();
  line("    It holds a full copy of the school's data. Remove it:");
  line();
  line(`      psql -d postgres -c 'DROP DATABASE IF EXISTS "${scratchDb}" WITH (FORCE)'`);
};

const main = async () => {
  line();
  line("EduConnect — restore rehearsal");
  line("=".repeat(52));
  line();
  line(`  live     ${liveDb}`);
  line(`  scratch  ${scratchDb}`);
  line();

  line("1. Fingerprinting the live database");
  const before = await fingerprint(url);
  ok(`${before.hash}  (${before.rows} rows)`);

  line();
  line("2. Dump");
  const { file, fresh } = await chooseDump();
  const mb = (statSync(file).size / 1024 / 1024).toFixed(2);
  ok(`${fresh ? "took" : "using"} ${path.basename(file)} — ${mb} MB`);

  line();
  line("3. Scratch database");
  await maintenance(`CREATE DATABASE "${scratchDb}"`);
  created = true;
  ok(`created ${scratchDb}`);

  line();
  line("4. Restore");
  await pg("pg_restore", [
    "--no-owner",
    "--no-privileges",
    "--dbname",
    libpqUrl(url, { database: scratchDb }),
    file,
  ]);
  ok("pg_restore finished without error");

  line();
  line("5. Fingerprinting the restored copy");
  const after = await fingerprint(libpqUrl(url, { database: scratchDb }));
  ok(`${after.hash}  (${after.rows} rows)`);

  line();
  line("=".repeat(52));
  line();
  if (before.hash === after.hash) {
    ok("FINGERPRINTS MATCH — this dump restores to the same database.");
    line();
    line("    That is the whole point: the backup is not a guess any more.");
  } else {
    bad("FINGERPRINTS DIFFER — do not rely on this backup.");
    line();
    line(`    live     ${before.hash}  (${before.rows} rows)`);
    line(`    restored ${after.hash}  (${after.rows} rows)`);
    line();
    line("    A difference of a few rows in auditLog or refreshToken usually means");
    line("    something was writing during the rehearsal — stop the API and retry.");
    line("    Anything larger is a real gap between the dump and the database.");
  }
  line();
  return before.hash === after.hash;
};

let passed = false;
try {
  passed = await main();
} catch (err) {
  line();
  bad(err.message);
  line();
} finally {
  await cleanup();
  line();
}
process.exit(passed ? 0 : 1);
