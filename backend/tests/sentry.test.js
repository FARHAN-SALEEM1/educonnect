import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import zlib from "node:zlib";
import express from "express";
import request from "supertest";
import * as Sentry from "@sentry/node";
import { readFile } from "node:fs/promises";

/**
 * What error reporting is allowed to send.
 *
 * Sentry is a third party, and on this system the thing most likely to end up
 * in an error report is a child. A request body here is a student's name and
 * date of birth, a guardian's phone number, a set of marks, or a password;
 * `req.user` carries a name and an email address; the refresh token sits in a
 * cookie. A school would be entirely right to end a contract over any of that
 * appearing in someone else's dashboard, and nobody would find out for months,
 * because the failure is silent and lives on a website the school never sees.
 *
 * So this test does not read the code or trust the configuration. It stands up
 * an HTTP server, hands the SDK a DSN pointing at it, drives a real failing
 * request through the real error handler, and reads the bytes that actually
 * left the process.
 */

/** Everything the reports must never contain, as it appears in the request. */
const SECRETS = {
  studentName: "Ayesha Siddiqui",
  guardianPhone: "03001234567",
  password: "not-a-real-password",
  userEmail: "head@qa-school.invalid",
  userName: "Mrs Qureshi",
  refreshCookie: "qa-refresh-token-value",
  bearer: "qa-access-token-value",
};

/** Envelopes received, as decoded text. */
const received = [];

let ingest;
let ingestPort;
let app;
let sentry;

/** Sentry posts newline-delimited JSON, gzipped unless it decides otherwise. */
const decode = (chunks, encoding) => {
  const raw = Buffer.concat(chunks);
  if (encoding === "gzip") {
    try {
      return zlib.gunzipSync(raw).toString("utf8");
    } catch {
      return raw.toString("utf8");
    }
  }
  return raw.toString("utf8");
};

beforeAll(async () => {
  ingest = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push(decode(chunks, req.headers["content-encoding"]));
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"id":"qa"}');
    });
  });

  await new Promise((resolve) => ingest.listen(0, "127.0.0.1", resolve));
  ingestPort = ingest.address().port;

  /**
   * The DSN has to exist before the module reads it, and both `env.js` and
   * `sentry.js` read their configuration once, at import. Hence the stub and
   * the reset: without them this suite would import the same inert instance
   * every other test file uses.
   */
  vi.stubEnv("SENTRY_DSN", `http://qapublickey@127.0.0.1:${ingestPort}/1`);
  vi.resetModules();

  sentry = await import("../src/config/sentry.js");
  const { errorHandler } = await import("../src/middleware/errorHandler.js");

  app = express();
  app.use(express.json());

  /**
   * Stands in for `authenticate`, carrying the same shape — including the name
   * and email that must not travel.
   */
  app.use((req, _res, next) => {
    req.user = {
      id: "qa-user-id",
      email: SECRETS.userEmail,
      name: SECRETS.userName,
      role: "ADMIN",
      instituteId: "qa-institute-id",
    };
    req.instituteId = "qa-institute-id";
    next();
  });

  // A route with a parameter, so the reported route can be compared against the
  // URL that was actually requested.
  app.post("/api/students/:id/marks", () => {
    throw new Error("QA: something unexpected broke while saving marks");
  });

  app.use(errorHandler);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => ingest.close(resolve));
});

describe("error reporting", () => {
  it("is enabled when a DSN is configured", () => {
    expect(sentry.sentryEnabled()).toBe(true);
  });

  it("reports a server fault and waits for it to leave the process", async () => {
    const res = await request(app)
      .post("/api/students/qa-student-cuid/marks")
      .set("Authorization", `Bearer ${SECRETS.bearer}`)
      .set("Cookie", `educonnect_rt=${SECRETS.refreshCookie}`)
      .send({
        studentName: SECRETS.studentName,
        guardianPhone: SECRETS.guardianPhone,
        password: SECRETS.password,
        marks: [{ subject: "Mathematics", score: 72 }],
      });

    // The caller is told nothing useful, which is the existing contract.
    expect(res.status).toBe(500);

    const flushed = await sentry.flushReports(5000);
    expect(flushed).toBe(true);
    expect(received.length).toBeGreaterThan(0);
  });

  /**
   * One assertion per secret rather than a loop, so a failure names which one
   * escaped instead of saying that something did.
   */
  describe("sends none of the request's personal data", () => {
    const payload = () => received.join("\n");

    it.each(Object.entries(SECRETS))("does not send %s", (_label, value) => {
      expect(payload()).not.toContain(value);
    });
  });

  it("does not send the student id from the URL path", () => {
    expect(received.join("\n")).not.toContain("qa-student-cuid");
  });

  it("reports the route pattern, not the URL that was asked for", () => {
    expect(received.join("\n")).toContain("/api/students/:id/marks");
  });

  /**
   * A scrubber that removes everything is not a scrubber, it is an off switch.
   * These are the four things kept on purpose, and the reason the report is
   * worth having: what broke, where, who was acting, and which school.
   */
  describe("keeps what makes a report actionable", () => {
    it("sends the error message", () => {
      expect(received.join("\n")).toContain(
        "QA: something unexpected broke while saving marks"
      );
    });

    it("sends the acting user's opaque id, and not their name", () => {
      expect(received.join("\n")).toContain("qa-user-id");
    });

    it("sends the role", () => {
      expect(received.join("\n")).toContain("ADMIN");
    });

    it("sends the institute", () => {
      expect(received.join("\n")).toContain("qa-institute-id");
    });
  });
});

/**
 * Without a DSN nothing is reported and nothing throws.
 *
 * This is the configuration every developer, the rest of this suite, and any
 * deployment that wants no third party actually runs under, so it is the one
 * that most needs pinning. The module under test here is the inert instance
 * the other test files share — imported normally, with no DSN stubbed.
 */
/**
 * Why this exists, separately from everything above.
 *
 * Every assertion in this file so far goes through `reportFault`, and all of
 * them passed while the reports a real server sent carried no acting user, no
 * role, no school and no route. The reason they passed is this environment:
 * the SDK's Express instrumentation does not patch Express under Vitest, so
 * `reportFault` is the only thing that ever captures, and its scope is the
 * only scope. On a real server the instrumentation captures a route's throw
 * first, and `reportFault`'s better-described copy is dropped as a duplicate.
 *
 * So these do not test `reportFault`. They test that the identity sits on the
 * REQUEST's scope, which is what makes it survive being captured by something
 * else — the one property a test in this environment can actually hold.
 */
describe("naming who is acting, for whatever captures the error", () => {
  it("puts the identity on the request scope, not on one report", async () => {
    received.length = 0;

    /**
     * The identity is set inside a scope that is then left, and the error is
     * captured outside it. That gap is the whole test. Setting and capturing
     * back to back proves nothing — the current scope and the request scope
     * are both in force, so writing to either one passes. In a real request
     * the scope that was current in `authenticate` is long gone by the time
     * the instrumentation captures a route's throw, and only data on the
     * isolation scope is still there.
     */
    Sentry.withScope(() => {
      sentry.identifyForReports({
        id: "scope-user-id",
        role: "TEACHER",
        instituteId: "scope-institute-id",
      });
    });

    // Captured the way the SDK's own instrumentation captures it, never
    // touching reportFault — which is the point.
    Sentry.captureException(new Error("QA: captured by something other than reportFault"));
    await sentry.flushReports(5000);

    const payload = received.join("\n");
    expect(payload).toContain("scope-user-id");
    expect(payload).toContain("scope-institute-id");
    expect(payload).toContain("TEACHER");
  });

  it("takes three named fields, so a whole user cannot leak through it", async () => {
    received.length = 0;

    // Handed the shape `authenticate` builds, name and email included.
    sentry.identifyForReports({
      id: "named-user-id",
      email: SECRETS.userEmail,
      name: SECRETS.userName,
      role: "ADMIN",
      instituteId: "named-institute-id",
    });

    Sentry.captureException(new Error("QA: identity must not carry the name"));
    await sentry.flushReports(5000);

    const payload = received.join("\n");
    expect(payload).toContain("named-user-id");
    expect(payload).not.toContain(SECRETS.userEmail);
    expect(payload).not.toContain(SECRETS.userName);
  });

  /**
   * The fix is only a fix if it runs before a route can throw. `authenticate`
   * is the one place that knows who is acting and is guaranteed to have run.
   *
   * This reads the source, which is a weaker thing to do than driving the
   * middleware — that would want the database and a signed token mocked, and
   * the suite resets modules around the DSN stub. The pattern is anchored to
   * the start of a line for a reason found the hard way: the first version
   * used `toContain`, and it passed with the call commented out.
   */
  it("is called by authenticate, which is early enough to matter", async () => {
    const source = await readFile(new URL("../src/middleware/auth.js", import.meta.url), "utf8");
    expect(source).toMatch(/^\s*identifyForReports\(req\.user\);\s*$/m);
  });
});
describe("error reporting without a DSN", () => {
  it("is disabled, and reporting is a no-op that returns false", async () => {
    vi.resetModules();
    vi.stubEnv("SENTRY_DSN", "");

    const inert = await import("../src/config/sentry.js");

    expect(inert.sentryEnabled()).toBe(false);
    expect(inert.reportFault(new Error("QA: goes nowhere"), null)).toBe(false);
    await expect(inert.flushReports()).resolves.toBe(true);

    vi.unstubAllEnvs();
  });
});
