import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import zlib from "node:zlib";
import express from "express";
import request from "supertest";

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
