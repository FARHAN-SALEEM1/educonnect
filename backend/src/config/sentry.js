import * as Sentry from "@sentry/node";
import { env } from "./env.js";

/**
 * Error reporting.
 *
 * With `SENTRY_DSN` set, server faults are reported to Sentry. Without it
 * every export here is a no-op and the console stays the only record — so
 * development, the test suite, and a deployment that would rather not involve
 * a third party all work with no configuration at all. This mirrors
 * `email.service.js`: an optional integration must never be the reason a
 * request fails.
 *
 * What this deliberately does NOT do is hand Sentry the request.
 *
 * The SDK is perfectly willing to attach bodies, cookies and headers by
 * itself. On this system a request body is a child's name, a guardian's phone
 * number, a set of marks, or a password; `req.user` carries a name and an
 * email address; and `req.originalUrl` carries the record ids of real people.
 * None of that is ours to send to a third party, and doing it accidentally is
 * precisely the kind of thing a school would be right to end a contract over.
 *
 * So nothing is attached automatically. `reportFault` builds the context by
 * hand from a short allowlist, and `scrub` below strips the same fields a
 * second time on the way out, in case an SDK default ever starts filling them
 * in. Two layers, because the failure here is silent and only discovered by
 * someone reading the dashboard months later.
 */

/**
 * Request headers that may be reported.
 *
 * An allowlist rather than a denylist. A denylist has to anticipate every
 * header that might carry a secret — `authorization`, `cookie`,
 * `x-api-key`, whatever a future proxy adds — and is wrong the moment one is
 * missed. `referer` is absent on purpose: it carries the previous URL, query
 * string and all.
 */
const REPORTABLE_HEADERS = new Set(["content-type", "content-length", "user-agent"]);

/**
 * Last pass before an event leaves the process.
 *
 * Everything removed here is something `reportFault` never sets in the first
 * place. That is the point: this is the net under the allowlist, not the
 * mechanism.
 */
const scrub = (event) => {
  if (event.request) {
    delete event.request.data; // the parsed body
    delete event.request.cookies; // the refresh-token cookie lives here
    delete event.request.query_string;

    /**
     * The URL, which carries record ids in its path:
     * `/api/students/clx7k2.../marks` names a child on every report. The
     * `http.route` and `http.method` tags say the same thing about the code
     * and nothing about the person, so nothing is lost by dropping this.
     */
    delete event.request.url;

    if (event.request.headers) {
      event.request.headers = Object.fromEntries(
        Object.entries(event.request.headers).filter(([name]) =>
          REPORTABLE_HEADERS.has(name.toLowerCase())
        )
      );
    }
  }

  // `sendDefaultPii: false` already withholds the client address. Deleting it
  // regardless costs nothing and survives someone flipping that flag on.
  if (event.user) delete event.user.ip_address;

  return event;
};

/**
 * The reporting settings, or nothing.
 *
 * Read defensively because several test files fake `config/env.js` with just
 * the handful of keys the module under test needs — `errorhandler.test.js`
 * supplies `{ isProd, nodeEnv }` and nothing else. Reaching straight into
 * `env.sentry.dsn` made importing the error handler throw in those files,
 * which is the wrong way round: an optional integration has no business
 * deciding whether unrelated code can be imported. A missing section means
 * off, like a missing DSN does.
 */
const config = env.sentry ?? {};

let active = false;

if (config.dsn) {
  Sentry.init({
    dsn: config.dsn,
    environment: config.environment || env.nodeEnv || "development",
    release: config.release || undefined,

    /**
     * No IP addresses, no automatic user identification.
     *
     * This is the SDK default; it is written out because it is the single
     * setting standing between a school's parents and a third-party log, and
     * a default is easier to flip by accident than a line someone has to
     * delete.
     */
    sendDefaultPii: false,

    /**
     * The collection policy, stated rather than inherited.
     *
     * `sendDefaultPii` does not govern this. At 11.29.0
     * `resolveDataCollectionOptions` reads only `dataCollection`, and its own
     * defaults turn everything on: cookies, request and response headers,
     * request and response bodies, query strings, and database query
     * parameters. `sendDefaultPii: false` is not in that resolution at all —
     * which is worth knowing, because believing otherwise is the natural
     * reading of the name.
     *
     * `beforeSend` already strips these from the event, and the test proves
     * it does. This stops them being gathered in the first place, which is
     * the better place to stop them: a scrubber only removes what it was
     * told to look for, and `databaseQueryData` — Prisma query parameters,
     * which on this system are the values of student records — is not
     * something it was told to look for.
     */
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },

    /**
     * No local variables in stack frames.
     *
     * Also the default. With it on, the frame that threw inside a marks
     * import would carry the whole batch of student records it was holding.
     */
    includeLocalVariables: false,

    /**
     * Performance tracing, off unless asked for.
     *
     * Traces are priced per transaction and this project does not read them.
     * They also describe every request, not just the broken ones, which is a
     * far larger surface to keep free of personal data than the handful of
     * faults we actually want to see.
     */
    tracesSampleRate: config.tracesSampleRate ?? 0,

    /**
     * No breadcrumbs.
     *
     * This is not caution, it is a leak that was observed. The Console
     * integration records every `console.*` call made while handling the
     * request and attaches them to the event — and the first thing
     * `errorHandler` does is log the method, the full URL and the error. So
     * the student id scrubbed out of `request` arrived again inside a
     * breadcrumb, with the stack trace alongside it.
     *
     * Switching off the one integration would not be enough. Breadcrumbs are
     * an open channel: every `console.log` anywhere in this codebase, and
     * every outbound HTTP call the payment client makes, would travel with
     * the next unrelated error. The error, its stack, the route and the
     * acting role are enough to find a bug. `tests/sentry.test.js` holds
     * this to it.
     */
    maxBreadcrumbs: 0,
    integrations: (defaults) =>
      defaults.filter((integration) => integration.name !== "Console"),

    beforeSend: scrub,
  });

  active = true;
  const rate = config.tracesSampleRate ?? 0;
  console.log(
    `[sentry] Error reporting enabled (environment: ${config.environment || env.nodeEnv})` +
      `${rate > 0 ? ` with traces at ${rate}` : ""}`
  );
} else {
  console.log("[sentry] No SENTRY_DSN — server faults will only be written to the console");
}

export const sentryEnabled = () => active;

/**
 * The route pattern a request matched, rather than the URL it asked for.
 *
 * `/api/students/clx7k2.../attendance` names a specific child on every error
 * in the dashboard, and groups nothing: a hundred failures on the same broken
 * endpoint arrive as a hundred unrelated issues. `/api/students/:id/attendance`
 * says the same thing about the code and nothing about the person.
 *
 * Express only fills `req.route` once a handler matches, so anything that
 * fails earlier — a 404, a body parser, a rate limiter — falls back to the
 * path with the query string cut off. That path can still contain an id,
 * which is why it is a fallback and not the normal case.
 */
const routeOf = (req) => {
  const pattern = req.route?.path;
  if (!pattern) return req.originalUrl.split("?")[0];
  return `${req.baseUrl}${pattern === "/" ? "" : pattern}`;
};

/**
 * Name who is acting, for every report this request produces.
 *
 * `reportFault` sets the same three things, and for a long time that looked
 * like enough. It is not. When a route throws, the SDK's own Express
 * instrumentation captures the error BEFORE our error handler ever runs, so
 * the event that reaches Sentry is that one — `reportFault`'s properly
 * described copy is dropped as a duplicate of it. The reports that arrived
 * carried the stack and nothing else: no acting user, no role, no school, no
 * route. Exactly the four things that make a report worth having, missing from
 * every report, while the unit test passed — because under Vitest the
 * instrumentation never patches Express, so there was no auto-capture to lose
 * to. Only a real run against a real ingest showed it.
 *
 * The fix is to be early rather than clever. Data on the ISOLATION scope
 * belongs to the request, so whatever captures the error — ours or the SDK's —
 * carries it. The Node SDK forks a fresh isolation scope per request, which is
 * what keeps one user's id off another user's report.
 *
 * Identity is the id: a cuid, meaningless outside this database. The name and
 * email sitting next to it on `req.user` are never passed, and the signature
 * destructures the three fields it wants so that handing it a whole user
 * cannot quietly start sending them.
 */
export const identifyForReports = ({ id, role, instituteId } = {}) => {
  if (!active) return false;

  try {
    const scope = Sentry.getIsolationScope();
    if (id) scope.setUser({ id });
    if (role) scope.setTag("role", role);
    if (instituteId) scope.setTag("institute", instituteId);
    return true;
  } catch {
    // Never let describing a report break the request it describes.
    return false;
  }
};
/**
 * Report a server fault.
 *
 * `req` is read for four things and nothing else: the method, the route
 * pattern, who was acting, and which school they were acting on. Identity is
 * the user's id — a cuid, meaningless outside this database — never the name
 * or email sitting next to it on `req.user`.
 *
 * Knowing the institute is what makes a report actionable: "fees broke" is
 * noise, "fees broke for this one school, which is the only one on the
 * monthly plan" is a lead. It is an opaque id, not a school's name.
 *
 * Never throws. A reporting failure must not turn a 500 into a crash, and the
 * caller has already written the full detail to the log either way.
 *
 * Returns whether the event was handed to the SDK, which the tests assert on.
 */
export const reportFault = (err, req) => {
  if (!active) return false;

  try {
    Sentry.withScope((scope) => {
      if (req) {
        const route = routeOf(req);

        scope.setTag("http.method", req.method);
        scope.setTag("http.route", route);

        /**
         * Named explicitly, because the SDK derives it from the URL that was
         * requested — which put the student id back into the event under
         * `transaction` after it had been stripped everywhere else. Grouping
         * improves as a side effect: every failure of this endpoint becomes
         * one issue instead of one per record touched.
         */
        scope.setTransactionName(`${req.method} ${route}`);

        if (req.user) {
          scope.setUser({ id: req.user.id });
          scope.setTag("role", req.user.role);
        }

        // `req.instituteId` is what `scopeToInstitute` resolved; `req.user`'s
        // own institute is the fallback for routes that never scope (auth,
        // health). A superadmin querying across the platform has neither.
        const institute = req.instituteId ?? req.user?.instituteId ?? null;
        if (institute) scope.setTag("institute", institute);
      }

      Sentry.captureException(err);
    });

    return true;
  } catch (reportingError) {
    // Deliberately console only: calling reportFault from inside its own
    // failure path is how a reporting bug becomes an infinite loop.
    console.error("[sentry] Failed to report an error:", reportingError?.message);
    return false;
  }
};

/**
 * Hand over whatever is queued, with a deadline.
 *
 * Reports are sent in the background, so a process that exits immediately
 * after a fatal error usually takes the report of that error down with it —
 * losing exactly the one event worth having. Called from the shutdown path.
 *
 * The timeout is a ceiling, not a wait: with nothing queued this returns at
 * once, and it never rejects.
 */
export const flushReports = async (timeoutMs = 2000) => {
  if (!active) return true;
  try {
    return await Sentry.flush(timeoutMs);
  } catch {
    return false;
  }
};
