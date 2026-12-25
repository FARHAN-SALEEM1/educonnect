import app from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./config/prisma.js";
import { startMaintenance } from "./services/maintenance.service.js";
import { assertNoDemoAccounts } from "./config/demo-guard.js";
import { reportFault, flushReports } from "./config/sentry.js";

const start = async () => {
  try {
    await connectDatabase();

    // Config is checked before this file even loads; this is the check that
    // needs the database, so it happens here — after connecting and before a
    // single request is served.
    await assertNoDemoAccounts();

    startMaintenance();

    const server = app.listen(env.port, () => {
      console.log(`
┌──────────────────────────────────────────────┐
│  EduConnect API                              │
│  http://localhost:${String(env.port).padEnd(27)}│
│  env: ${env.nodeEnv.padEnd(39)}│
└──────────────────────────────────────────────┘`);
    });

    const shutdown = async (signal) => {
      console.log(`\n[server] ${signal} received — shutting down`);
      server.close(async () => {
        await disconnectDatabase();
        await flushReports();
        process.exit(0);
      });
      // Don't hang forever if a connection refuses to close.
      setTimeout(() => process.exit(1), 10000).unref();
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));

    /**
     * A promise nobody awaited, rejected.
     * 
     * `reason` is whatever was thrown, which need not be an Error at all —
     * a bare string reaches Sentry as an untyped message with no stack and
     * groups with every other one, so it is wrapped before being sent.
     */
    process.on("unhandledRejection", (reason) => {
      console.error("[server] Unhandled rejection:", reason);
      reportFault(
        reason instanceof Error ? reason : new Error(`Unhandled rejection: ${reason}`)
      );
    });

    /**
     * An exception that reached the top of the stack.
     *
     * Node prints this and exits on its own, so the process was going to die
     * either way; the handler exists to get the report out first. It still
     * exits, and deliberately so — once an exception has escaped, the
     * process is in a state no code here reasoned about, and a server that
     * keeps answering from it is worse than one that restarts.
     *
     * This is the single most valuable thing Sentry reports. A crash leaves
     * nothing behind on a managed host: the container is replaced and its
     * console goes with it.
     */
    process.on("uncaughtException", async (err) => {
      console.error("[server] Uncaught exception:", err);
      reportFault(err);
      await flushReports();
      process.exit(1);
    });
  } catch (err) {
    console.error("[server] Failed to start:", err);
    process.exit(1);
  }
};

start();
