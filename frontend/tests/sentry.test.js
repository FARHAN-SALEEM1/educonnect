import { describe, expect, it, vi } from "vitest";

/**
 * What the browser is allowed to send to Sentry.
 *
 * `src/sentry.js` makes a promise: a guardian's name, a mobile number, a
 * child's marks and anything typed into a form do not leave the browser, even
 * when an error does. That promise was checked once, by driving the real
 * portal against a local ingest server and reading the envelope — which proved
 * it was true that afternoon and pins nothing afterwards. Three of the SDK's
 * defaults put all of it on the wire, so the next edit to that file is one
 * careless line away from undoing it silently, and nobody would find out from
 * a page that still works.
 *
 * So these read the options the SDK is actually handed, and run the real
 * scrubber over an event carrying the things a school portal would carry. The
 * SDK is mocked; the module under test is not.
 *
 * The thing to understand before changing any of this: `beforeSend` cannot
 * reach everything. `dataCollection.userInfo` does not put an address in the
 * event — it writes `infer_ip: "auto"` into the envelope's SDK metadata and
 * lets Sentry's ingest take the address from the connection. No amount of
 * deleting fields in `beforeSend` touches an instruction that was never in the
 * event body, which is why the options are asserted here too and not only the
 * scrubbing.
 */

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  setUser: vi.fn(),
  setTag: vi.fn(),
}));

vi.mock("@sentry/react", () => sentry);

const DSN = "https://qapublickey@127.0.0.1/1";

/** Loads the module fresh, with or without a DSN, and returns it plus the options. */
const load = async (dsn) => {
  vi.resetModules();
  sentry.init.mockClear();
  sentry.setUser.mockClear();
  sentry.setTag.mockClear();
  vi.stubEnv("VITE_SENTRY_DSN", dsn ?? "");

  const mod = await import("../src/sentry.js");
  return { mod, options: sentry.init.mock.calls[0]?.[0] };
};

describe("with no DSN", () => {
  /**
   * Every local build and every deployment that would rather not involve a
   * third party. Nothing may be sent, and nothing may break either.
   */
  it("starts nothing and reports itself as off", async () => {
    const { mod, options } = await load("");

    expect(sentry.init).not.toHaveBeenCalled();
    expect(options).toBeUndefined();
    expect(mod.sentryEnabled()).toBe(false);

    vi.unstubAllEnvs();
  });

  it("identifies nobody, rather than queueing it for later", async () => {
    const { mod } = await load("");

    mod.identify({ id: "cmstaz2ym00293nygzr4wui7u", role: "teacher" });

    expect(sentry.setUser).not.toHaveBeenCalled();
    expect(sentry.setTag).not.toHaveBeenCalled();

    vi.unstubAllEnvs();
  });
});

describe("the options the SDK is handed", () => {
  /**
   * `userInfo` is the one that matters most and the one a reader is least
   * likely to guess at: with it on, every parent and teacher using the portal
   * has their IP address recorded by a third party, and `beforeSend` cannot
   * prevent it.
   */
  it("states the whole collection policy instead of inheriting it", async () => {
    const { options } = await load(DSN);

    expect(options.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    });

    vi.unstubAllEnvs();
  });

  it("keeps no breadcrumbs and installs the scrubber", async () => {
    const { options } = await load(DSN);

    expect(options.maxBreadcrumbs).toBe(0);
    // Not "a scrub function exists" — that it is wired in as beforeSend.
    expect(typeof options.beforeSend).toBe("function");

    vi.unstubAllEnvs();
  });

  /**
   * The two integrations that manufacture the dangerous breadcrumbs.
   *
   * `Breadcrumbs` records which element was clicked, by its text, and which
   * field was typed into — on a portal, "clicked Ayesha Siddiqui", "typed in
   * guardian-phone". `Console` records every `console.*` call, which is how
   * the identical leak arrived through a side door on the server.
   */
  it("removes the Breadcrumbs and Console integrations and leaves the rest", async () => {
    const { options } = await load(DSN);

    const defaults = [
      { name: "InboundFilters" },
      { name: "FunctionToString" },
      { name: "Breadcrumbs" },
      { name: "GlobalHandlers" },
      { name: "Console" },
      { name: "LinkedErrors" },
    ];

    const kept = options.integrations(defaults).map((i) => i.name);

    expect(kept).not.toContain("Breadcrumbs");
    expect(kept).not.toContain("Console");
    expect(kept).toEqual(["InboundFilters", "FunctionToString", "GlobalHandlers", "LinkedErrors"]);

    vi.unstubAllEnvs();
  });

  /**
   * Session replay records the screen. On these portals that is a video of
   * named children's marks and a school's finances leaving the building, and
   * it is the first thing Sentry's own setup guide suggests adding.
   */
  it("adds neither replay nor tracing", async () => {
    const { options } = await load(DSN);

    expect(options.tracesSampleRate).toBe(0);
    expect(JSON.stringify(Object.keys(options))).not.toMatch(/replay/i);

    const kept = options
      .integrations([{ name: "Replay" }, { name: "ReplayCanvas" }, { name: "BrowserTracing" }])
      .map((i) => i.name);

    // Not in the SDK's defaults at 11.29.0 — this pins that nobody added them.
    expect(kept).toEqual(["Replay", "ReplayCanvas", "BrowserTracing"]);
    expect(options.integrations).toBeTypeOf("function");

    vi.unstubAllEnvs();
  });
});

describe("what the scrubber strips", () => {
  /** An error on a school portal, carrying what such an error really carries. */
  const schoolEvent = () => ({
    request: {
      url: "https://school.example/reset-password?token=TOKEN_A_REAL_CREDENTIAL&email=nida@families.test",
      method: "POST",
      query_string: "token=TOKEN_A_REAL_CREDENTIAL",
      cookies: { ec_refresh: "REFRESH_COOKIE_VALUE" },
      headers: { Authorization: "Bearer BEARER_TOKEN_VALUE", "User-Agent": "QA" },
      data: {
        subject: "About Hania Malik attendance",
        body: "Guardian phone on file is 03001234567",
      },
    },
    breadcrumbs: [
      { category: "ui.click", message: "body > div > button[Bilal Raza]" },
      { category: "console", level: "error", message: "failed for Zain Ahmed (03007777777)" },
    ],
    user: { id: "cmstaz2ym00293nygzr4wui7u", ip_address: "203.0.113.44" },
    exception: { values: [{ type: "TypeError", value: "x is not a function" }] },
  });

  const SECRETS = {
    "the reset token": "TOKEN_A_REAL_CREDENTIAL",
    "a guardian's email": "nida@families.test",
    "the refresh cookie": "REFRESH_COOKIE_VALUE",
    "the bearer token": "BEARER_TOKEN_VALUE",
    "a student's name in a typed subject": "Hania Malik",
    "a mobile number someone typed": "03001234567",
    "a student's name from a click": "Bilal Raza",
    "a student's name from console.error": "Zain Ahmed",
    "a mobile number from console.error": "03007777777",
    "the visitor's IP address": "203.0.113.44",
  };

  it.each(Object.entries(SECRETS))("does not send %s", async (_label, secret) => {
    const { options } = await load(DSN);

    const sent = JSON.stringify(options.beforeSend(schoolEvent()));
    expect(sent).not.toContain(secret);

    vi.unstubAllEnvs();
  });

  it("empties the request of everything but its method", async () => {
    const { options } = await load(DSN);
    const sent = options.beforeSend(schoolEvent());

    expect(sent.request.data).toBeUndefined();
    expect(sent.request.cookies).toBeUndefined();
    expect(sent.request.headers).toBeUndefined();
    expect(sent.request.query_string).toBeUndefined();
    expect(sent.request.method).toBe("POST");

    vi.unstubAllEnvs();
  });

  /**
   * Deleted outright rather than left to `maxBreadcrumbs: 0`, so the guarantee
   * survives somebody raising that number to debug something.
   */
  it("drops the breadcrumbs even though none should have been recorded", async () => {
    const { options } = await load(DSN);

    expect(options.beforeSend(schoolEvent()).breadcrumbs).toBeUndefined();

    vi.unstubAllEnvs();
  });

  /**
   * The address is the one field that is trimmed rather than removed. Which
   * screen someone was on is most of what makes a browser error legible, and
   * navigation here is `#/students` and `#/fees` — the name of a tab, not the
   * id of a child.
   */
  it("keeps the page but not the query string", async () => {
    const { options } = await load(DSN);

    const sent = options.beforeSend({
      request: { url: "https://school.example/app?token=SECRET#/fees" },
    });

    expect(sent.request.url).toContain("school.example");
    expect(sent.request.url).toContain("/app");
    expect(sent.request.url).toContain("#/fees");
    expect(sent.request.url).not.toContain("SECRET");
    expect(sent.request.url).not.toContain("?");

    vi.unstubAllEnvs();
  });

  it("drops everything after the first ? when the address will not parse", async () => {
    const { options } = await load(DSN);

    const sent = options.beforeSend({ request: { url: "not a url?token=SECRET" } });

    expect(sent.request.url).toBe("not a url");

    vi.unstubAllEnvs();
  });

  /** An error can reach this before a request or a user is attached to it. */
  it("survives an event with no request and no user", async () => {
    const { options } = await load(DSN);

    expect(() => options.beforeSend({})).not.toThrow();
    expect(options.beforeSend({ exception: {} })).toEqual({ exception: {} });

    vi.unstubAllEnvs();
  });

  it("keeps the error itself, which is the point of sending anything", async () => {
    const { options } = await load(DSN);

    const sent = options.beforeSend(schoolEvent());

    expect(sent.exception.values[0].value).toBe("x is not a function");
    expect(sent.user.id).toBe("cmstaz2ym00293nygzr4wui7u");

    vi.unstubAllEnvs();
  });
});

describe("who the error happened to", () => {
  /**
   * An id and a category, not a person. The name and email sit on the same
   * user object and must not travel with them.
   */
  it("sends the id, the role and the institute, and nothing else", async () => {
    const { mod } = await load(DSN);

    mod.identify({
      id: "cmstaz2ym00293nygzr4wui7u",
      role: "teacher",
      instituteId: "cminst0001",
      name: "Sara Ahmed",
      email: "sara@school.test",
    });

    expect(sentry.setUser).toHaveBeenCalledWith({ id: "cmstaz2ym00293nygzr4wui7u" });

    const tags = Object.fromEntries(sentry.setTag.mock.calls);
    expect(tags).toEqual({ role: "teacher", institute: "cminst0001" });

    const everything = JSON.stringify([sentry.setUser.mock.calls, sentry.setTag.mock.calls]);
    expect(everything).not.toContain("Sara Ahmed");
    expect(everything).not.toContain("sara@school.test");

    vi.unstubAllEnvs();
  });

  it("clears the user on sign-out", async () => {
    const { mod } = await load(DSN);

    mod.identify(null);

    expect(sentry.setUser).toHaveBeenCalledWith(null);
    expect(Object.fromEntries(sentry.setTag.mock.calls)).toEqual({
      role: undefined,
      institute: undefined,
    });

    vi.unstubAllEnvs();
  });

  it("leaves the institute tag alone for a user who has no institute", async () => {
    const { mod } = await load(DSN);

    mod.identify({ id: "cmsa0000", role: "SUPER_ADMIN" });

    expect(Object.fromEntries(sentry.setTag.mock.calls)).toEqual({ role: "SUPER_ADMIN" });

    vi.unstubAllEnvs();
  });
});
