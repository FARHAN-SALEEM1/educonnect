/**
 * Proves that this installation can actually deliver a text message.
 *
 *   npm run sms:verify -- 03001234567
 *
 * Absence alerts are the reason this matters. A guardian who learns at 9am
 * that their child never arrived can do something about it; one who learns at
 * 4pm cannot, and email does not reach most guardians here at all. So a school
 * that has turned SMS on needs to know it works before it starts relying on
 * it — not after the first morning nobody was told.
 *
 * It sends a **real message through the real code path** — `sendSms`, the same
 * function the register and the billing run call, with the same provider and
 * the same guards — rather than a parallel "test" send that could pass while
 * the real one fails.
 *
 * Four questions, asked separately, because they fail for different reasons
 * and one "it did not arrive" hides which:
 *
 *   1. Is a provider configured, and completely?  (nothing sent yet)
 *   2. Can we reach the gateway?                  (provider.verify)
 *   3. Does it accept a message?                  (a real send, and a real
 *                                                  charge — one segment)
 *   4. Did a phone actually buzz?                 (only you can answer that)
 *
 * The fourth is not a formality. A local gateway answering "OK" means it took
 * the message, not that a carrier delivered it: an unregistered sender mask is
 * accepted at the gateway and dropped by the network, silently, every time.
 *
 * No credential is ever printed.
 */
import "dotenv/config";
import { env } from "../src/config/env.js";
import { getSmsProvider, sendSms, smsEnabled, segmentsFor } from "../src/services/sms/index.js";

const to = process.argv[2];

const line = (s = "") => console.log(s);
const ok = (s) => console.log(`  ✓ ${s}`);
const bad = (s) => console.log(`  ✗ ${s}`);
const note = (s) => console.log(`    ${s}`);

/** Shows a value's shape without showing the value. */
const shape = (v) => (v ? `set (${String(v).length} chars)` : "not set");

if (!/^03\d{9}$/.test(to ?? "")) {
  line();
  line("Usage:  npm run sms:verify -- 03001234567");
  line();
  line("Give a mobile number you are holding — the last check is you");
  line("confirming the message arrived. Eleven digits, starting 03, no");
  line("dashes: exactly what this system stores.");
  line();
  process.exit(1);
}

const run = async () => {
  line();
  line("SMS delivery check");
  line("──────────────────");
  line();

  // 1. Configuration
  line(`1. Configuration (SMS_PROVIDER=${env.sms.provider || "console"})`);

  if (!smsEnabled()) {
    bad("No gateway configured — messages are written to the log and nothing is sent");
    note("Set SMS_PROVIDER to twilio or gateway. See .env.example.");
    line();
    process.exit(1);
  }

  const providerKey = String(env.sms.provider).toUpperCase();

  if (providerKey === "TWILIO") {
    ok(`account SID ${shape(env.sms.twilio.accountSid)}`);
    ok(`auth token ${shape(env.sms.twilio.authToken)}`);
    if (env.sms.twilio.messagingServiceSid) {
      ok("sending via a messaging service");
    } else if (!env.sms.from) {
      bad("Neither SMS_FROM nor SMS_TWILIO_MESSAGING_SERVICE_SID is set");
      process.exit(1);
    } else if (/^[A-Za-z]/.test(env.sms.from)) {
      bad(`SMS_FROM is a word (${env.sms.from})`);
      note("Pakistani networks drop alphanumeric senders without a registered mask.");
      note("Use a Twilio number in E.164, e.g. +12025550123.");
      process.exit(1);
    } else {
      ok(`sending from ${env.sms.from}`);
    }
  } else {
    ok(`gateway ${env.sms.gateway.url || "NOT SET"}`);
    if (!env.sms.gateway.url) process.exit(1);
    ok(`${env.sms.gateway.method} ${env.sms.gateway.method === "POST" ? `(${env.sms.gateway.format})` : ""}`);
    ok(`number sent as "${env.sms.gateway.numberFormat}"`);
    ok(`fields: ${env.sms.gateway.toField} / ${env.sms.gateway.textField}`);
    ok(`fixed params ${shape(env.sms.gateway.params)}`);

    if (env.sms.gateway.successContains) {
      ok(`a reply counts as sent when it contains "${env.sms.gateway.successContains}"`);
    } else {
      bad("SMS_GATEWAY_SUCCESS_CONTAINS is not set");
      note("Many local gateways answer HTTP 200 with the failure in the body, so");
      note("an account out of credit would be reported as delivered. Send one");
      note("message, look at what the gateway replies, and put a word from the");
      note("success reply here.");
    }
  }

  // 2. Reachability
  line();
  line("2. Reachability");

  const provider = await getSmsProvider();

  if (typeof provider.verify === "function") {
    const result = await provider.verify();
    if (result.ok) ok(result.detail ? `reachable — ${result.detail}` : "reachable");
    else {
      bad(`cannot reach it: ${result.reason}`);
      line();
      process.exit(1);
    }
  } else {
    note("This provider offers no reachability check; the send below is the test.");
  }

  // 3. A real send
  line();
  line("3. Sending one real message");

  const text = `EduConnect delivery check. If you are reading this, SMS works. No action needed.`;
  const { segments, encoding } = segmentsFor(text);
  note(`${segments} segment (${encoding}) — this will be charged`);

  const result = await sendSms({ to, text });

  if (!result.delivered) {
    bad(`the gateway did not accept it: ${result.reason}`);
    line();
    process.exit(1);
  }

  ok(`accepted${result.id ? ` (id ${result.id})` : ""}`);

  // 4. The part no script can answer
  line();
  line("4. Did the phone buzz?");
  note("Look at it now. A gateway accepting a message is not delivery — an");
  note("unregistered sender mask is accepted here and dropped by the network.");
  note("If nothing arrived within a minute or two, the gateway took your money");
  note("and the carrier refused it; ask your provider about your mask.");
  line();
};

run().catch((err) => {
  line();
  bad(err.message);
  line();
  process.exit(1);
});
