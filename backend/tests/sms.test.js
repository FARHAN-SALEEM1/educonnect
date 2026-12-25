import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";

/**
 * SMS, watched working.
 *
 * `utils/notifications.js` records why a notification preference was deleted
 * rather than implemented: there were no SMTP credentials, so it "would ship
 * as a second promise nobody had watched work". That rule applies to this
 * feature more than it applied to that one, because a school pays per message
 * and is told in the UI how many went out.
 *
 * So the gateway here is not mocked. A real HTTP server stands in for a
 * provider, the real `gateway.js` posts to it, and the assertions are about
 * the request that arrived. What is still unproven, and cannot be proven from
 * here, is that a Pakistani carrier accepts the result — that needs an account
 * and a registered mask, and no amount of local testing substitutes for it.
 */

/** Requests the stand-in gateway received. */
const calls = [];

let gatewayServer;
let gatewayUrl;

beforeAll(async () => {
  gatewayServer = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      calls.push({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body: Buffer.concat(chunks).toString("utf8"),
      });

      // `fail=1` asks for the case that matters most: HTTP 200 with the
      // failure in the body, which is how local gateways report an empty
      // account.
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(url.searchParams.get("text")?.includes("TRIGGER_FAILURE") ? "ERROR: insufficient balance" : "OK 12345");
    });
  });

  await new Promise((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
  gatewayUrl = `http://127.0.0.1:${gatewayServer.address().port}/send`;
});

afterAll(async () => {
  await new Promise((resolve) => gatewayServer.close(resolve));
});

describe("what a message costs", () => {
  it("counts plain Latin text as one GSM-7 segment up to 160 characters", async () => {
    const { segmentsFor } = await import("../src/services/sms/provider.js");

    expect(segmentsFor("a".repeat(160))).toMatchObject({ encoding: "gsm7", segments: 1 });
    expect(segmentsFor("a".repeat(161))).toMatchObject({ encoding: "gsm7", segments: 2 });
  });

  /**
   * The expensive mistake, and the reason this is a function rather than a
   * length check: one character outside GSM-7 more than halves the capacity of
   * every segment in the message.
   */
  it("drops the whole message to 70 characters when one character is not GSM-7", async () => {
    const { segmentsFor } = await import("../src/services/sms/provider.js");

    const latin = "a".repeat(100);
    expect(segmentsFor(latin).segments).toBe(1);

    // One Urdu letter. Same length, twice the price.
    expect(segmentsFor(`${"a".repeat(99)}ا`)).toMatchObject({ encoding: "ucs2", segments: 2 });

    // A curly apostrophe is the one that arrives by accident, pasted from Word.
    expect(segmentsFor(`${"a".repeat(99)}\u2019`)).toMatchObject({ encoding: "ucs2" });
  });

  it("charges two units for the GSM extension characters", async () => {
    const { segmentsFor } = await import("../src/services/sms/provider.js");

    expect(segmentsFor("[").units).toBe(2);
    expect(segmentsFor("a").units).toBe(1);
  });
});

describe("numbers this system will not dial", () => {
  /**
   * These never reach a provider. Rows predate the validator, arrive by CSV
   * import and get edited by hand, so a number that `validators/common.js`
   * would reject today can still be sitting in the table — and a gateway
   * handed one either charges for a rejection or silently delivers nowhere.
   */
  it.each([
    ["nothing at all", ""],
    ["null", null],
    ["a landline", "04235678901"],
    ["ten digits", "0300123456"],
    ["twelve digits", "030012345678"],
    ["formatted with dashes", "0300-1234567"],
    ["an E.164 number", "+923001234567"],
  ])("refuses %s without calling the gateway", async (_label, value) => {
    vi.resetModules();
    const { sendSms } = await import("../src/services/sms/index.js");

    const before = calls.length;
    const result = await sendSms({ to: value, text: "QA" });

    expect(result.delivered).toBe(false);
    expect(["no-phone", "invalid-phone"]).toContain(result.reason);
    expect(calls.length).toBe(before);
  });

  it("refuses an empty message", async () => {
    vi.resetModules();
    const { sendSms } = await import("../src/services/sms/index.js");

    expect(await sendSms({ to: "03001234567", text: "   " })).toMatchObject({
      delivered: false,
      reason: "empty-message",
    });
  });
});

describe("with no gateway configured", () => {
  /**
   * The configuration everything runs under by default. The guarantee that
   * matters is the second one: an unconfigured install must not report a
   * message as sent, or a school reads "reminders sent to 240 guardians" in
   * the UI while nothing has left the building.
   */
  it("is disabled and reports the message as not delivered", async () => {
    vi.resetModules();
    vi.stubEnv("SMS_PROVIDER", "");

    const { sendSms, smsEnabled } = await import("../src/services/sms/index.js");

    expect(smsEnabled()).toBe(false);
    expect(await sendSms({ to: "03001234567", text: "QA" })).toMatchObject({
      delivered: false,
      reason: "sms-not-configured",
    });

    vi.unstubAllEnvs();
  });
});

describe("a provider this build does not have", () => {
  /**
   * Production refuses to start on an unknown SMS_PROVIDER (see
   * config/env.js) because the alternative is the quietest failure of the
   * three: the server starts, `smsEnabled()` answers true since the value
   * is not "console", the UI offers to text guardians, and every send dies
   * where nothing is watching. Development has to survive the typo, so it
   * is reported rather than thrown.
   */
  it("reports the failure instead of throwing out of a register save", async () => {
    vi.resetModules();
    vi.stubEnv("SMS_PROVIDER", "carrierpigeon");

    const { sendSms } = await import("../src/services/sms/index.js");

    await expect(sendSms({ to: "03001234567", text: "QA" })).resolves.toMatchObject({
      delivered: false,
      reason: "provider-error",
    });

    vi.unstubAllEnvs();
  });

  /**
   * The two lists have to agree: a name env.js accepts and the registry
   * does not would pass the startup check and fail at the first alert.
   * `sms/index.js` asserts this at import, so a mismatch is a crash rather
   * than a test failure — this pins the set itself.
   */
  it("knows exactly the providers config/env.js accepts", async () => {
    vi.resetModules();
    const { KNOWN_SMS_PROVIDERS } = await import("../src/config/env.js");

    expect([...KNOWN_SMS_PROVIDERS].sort()).toEqual(["console", "gateway", "twilio"]);

    // Importing at all proves the registry covers every one of them.
    await expect(import("../src/services/sms/index.js")).resolves.toBeTruthy();
  });
});

describe("against a real gateway", () => {
  /** Loads the module graph with the stand-in gateway configured. */
  const withGateway = async (extra = {}) => {
    vi.resetModules();
    vi.stubEnv("SMS_PROVIDER", "gateway");
    vi.stubEnv("SMS_GATEWAY_URL", gatewayUrl);
    vi.stubEnv("SMS_GATEWAY_METHOD", "GET");
    vi.stubEnv("SMS_GATEWAY_PARAMS", "api_key=qa-key&username=qa-user");
    vi.stubEnv("SMS_GATEWAY_SUCCESS_CONTAINS", "OK");
    for (const [k, v] of Object.entries(extra)) vi.stubEnv(k, v);
    return import("../src/services/sms/index.js");
  };

  it("delivers, and sends the number with a country code and no leading zero", async () => {
    const { sendSms } = await withGateway();
    const before = calls.length;

    const result = await sendSms({ to: "03001234567", text: "QA: absence alert" });

    expect(result.delivered).toBe(true);
    expect(calls.length).toBe(before + 1);

    const sent = calls[calls.length - 1];
    expect(sent.query.to).toBe("923001234567");
    expect(sent.query.text).toBe("QA: absence alert");

    // The fixed credentials travel with every send.
    expect(sent.query.api_key).toBe("qa-key");
    expect(sent.query.username).toBe("qa-user");

    vi.unstubAllEnvs();
  });

  it("sends the local number when the provider asks for that shape", async () => {
    const { sendSms } = await withGateway({ SMS_GATEWAY_NUMBER_FORMAT: "local" });

    await sendSms({ to: "03001234567", text: "QA: local format" });
    expect(calls[calls.length - 1].query.to).toBe("03001234567");

    vi.unstubAllEnvs();
  });

  it("sends E.164 when the provider asks for that shape", async () => {
    const { sendSms } = await withGateway({ SMS_GATEWAY_NUMBER_FORMAT: "e164" });

    await sendSms({ to: "03001234567", text: "QA: e164 format" });
    expect(calls[calls.length - 1].query.to).toBe("+923001234567");

    vi.unstubAllEnvs();
  });

  it("uses the field names the provider wants", async () => {
    const { sendSms } = await withGateway({
      SMS_GATEWAY_TO_FIELD: "msisdn",
      SMS_GATEWAY_TEXT_FIELD: "message",
    });

    await sendSms({ to: "03001234567", text: "QA: renamed fields" });

    const sent = calls[calls.length - 1];
    expect(sent.query.msisdn).toBe("923001234567");
    expect(sent.query.message).toBe("QA: renamed fields");
    expect(sent.query.to).toBeUndefined();

    vi.unstubAllEnvs();
  });

  it("can POST a form instead", async () => {
    const { sendSms } = await withGateway({ SMS_GATEWAY_METHOD: "POST" });

    await sendSms({ to: "03001234567", text: "QA: posted" });

    const sent = calls[calls.length - 1];
    expect(sent.method).toBe("POST");
    expect(new URLSearchParams(sent.body).get("text")).toBe("QA: posted");

    vi.unstubAllEnvs();
  });

  it("can POST JSON instead", async () => {
    const { sendSms } = await withGateway({
      SMS_GATEWAY_METHOD: "POST",
      SMS_GATEWAY_FORMAT: "json",
    });

    await sendSms({ to: "03001234567", text: "QA: json" });

    const sent = calls[calls.length - 1];
    expect(sent.method).toBe("POST");
    expect(JSON.parse(sent.body).text).toBe("QA: json");

    vi.unstubAllEnvs();
  });

  /**
   * The failure this whole provider was shaped around.
   *
   * Local gateways answer 200 and put the reason in the body. Trusting the
   * status would mean a school out of credit is told every reminder was
   * delivered — the silent success that `utils/notifications.js` exists to
   * prevent.
   */
  it("treats HTTP 200 with an error in the body as a failure", async () => {
    const { sendSms } = await withGateway();

    const result = await sendSms({ to: "03001234567", text: "QA TRIGGER_FAILURE" });

    expect(result.delivered).toBe(false);
    expect(result.reason).toContain("insufficient balance");

    vi.unstubAllEnvs();
  });

  /**
   * And the cost of not configuring the marker, which is why its absence is an
   * advisory at startup: the same rejection now reads as a success.
   */
  it("cannot tell, with no success marker configured", async () => {
    const { sendSms } = await withGateway({ SMS_GATEWAY_SUCCESS_CONTAINS: "" });

    const result = await sendSms({ to: "03001234567", text: "QA TRIGGER_FAILURE" });
    expect(result.delivered).toBe(true);

    vi.unstubAllEnvs();
  });

  it("reports an unreachable gateway rather than throwing", async () => {
    const { sendSms } = await withGateway({
      SMS_GATEWAY_URL: "http://127.0.0.1:1/send",
    });

    const result = await sendSms({ to: "03001234567", text: "QA: nowhere" });

    expect(result.delivered).toBe(false);
    expect(result.reason).toContain("gateway:");

    vi.unstubAllEnvs();
  });
});

describe("what the messages say", () => {
  const compose = async () => {
    vi.resetModules();
    vi.stubEnv("SMS_PROVIDER", "gateway");
    vi.stubEnv("SMS_GATEWAY_URL", gatewayUrl);
    vi.stubEnv("SMS_GATEWAY_SUCCESS_CONTAINS", "OK");
    return import("../src/services/sms.service.js");
  };

  const lastText = () => calls[calls.length - 1].query.text;

  it("names one absent child", async () => {
    const { sendAbsenceAlertSms } = await compose();

    await sendAbsenceAlertSms({
      to: "03001234567",
      instituteName: "Beaconhouse School",
      date: "25 Dec 2026",
      students: [{ name: "Hania Malik" }],
    });

    expect(lastText()).toBe(
      "Beaconhouse School: Hania was marked absent on 25 Dec 2026. Please contact the school if this is not expected."
    );

    vi.unstubAllEnvs();
  });

  it("names two, and counts beyond that", async () => {
    const { sendAbsenceAlertSms } = await compose();

    await sendAbsenceAlertSms({
      to: "03001234567",
      instituteName: "Beaconhouse School",
      date: "25 Dec 2026",
      students: [{ name: "Hania Malik" }, { name: "Zain Ahmed" }],
    });
    expect(lastText()).toContain("Hania and Zain were marked absent");

    await sendAbsenceAlertSms({
      to: "03001234567",
      instituteName: "Beaconhouse School",
      date: "25 Dec 2026",
      students: [{ name: "A B" }, { name: "C D" }, { name: "E F" }],
    });
    expect(lastText()).toContain("3 of your children were marked absent");

    vi.unstubAllEnvs();
  });

  /**
   * A guardian cannot tell who is texting them: an SMS from a gateway carries
   * no sender a phone can resolve to a name. So the school's own name has to be
   * in the message, and a long one must not push the sentence out of a segment.
   */
  it("shortens a school name long enough to cost a second segment", async () => {
    const { sendAbsenceAlertSms, segmentsFor } = await compose();

    await sendAbsenceAlertSms({
      to: "03001234567",
      instituteName: "The Educators Boys Campus Township Lahore Branch II",
      date: "25 Dec 2026",
      students: [{ name: "Hania Malik" }],
    });

    const text = lastText();
    expect(text.startsWith("The Educators Boys:")).toBe(true);
    expect(segmentsFor(text).segments).toBe(1);

    vi.unstubAllEnvs();
  });

  it("puts the fee total in, and leaves the breakdown out", async () => {
    const { sendFeeReminderSms, segmentsFor } = await compose();

    await sendFeeReminderSms({
      to: "03001234567",
      instituteName: "Beaconhouse School",
      total: 45000,
    });

    const text = lastText();
    expect(text).toContain("PKR 45,000");
    expect(text).toContain("parent portal");
    expect(segmentsFor(text).segments).toBe(1);

    vi.unstubAllEnvs();
  });

  /**
   * The spend guard. These fan out to every guardian at once, so a template
   * that grows past the cap would multiply one sweep across a whole school.
   */
  it("refuses to send more segments than the cap allows", async () => {
    vi.resetModules();
    vi.stubEnv("SMS_PROVIDER", "gateway");
    vi.stubEnv("SMS_GATEWAY_URL", gatewayUrl);
    vi.stubEnv("SMS_GATEWAY_SUCCESS_CONTAINS", "OK");
    vi.stubEnv("SMS_MAX_SEGMENTS", "1");

    const { sendAbsenceAlertSms } = await import("../src/services/sms.service.js");

    const before = calls.length;
    const result = await sendAbsenceAlertSms({
      to: "03001234567",
      instituteName: "Beaconhouse School",
      date: "25 Dec 2026",
      // Four named children, each name long enough to push it over one segment.
      students: Array.from({ length: 2 }, (_, i) => ({
        name: `${"Muhammad".repeat(6)}${i} Khan`,
      })),
    });

    expect(result.delivered).toBe(false);
    expect(result.reason).toBe("too-long");
    expect(calls.length).toBe(before);

    vi.unstubAllEnvs();
  });
});
