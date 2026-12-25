import { env } from "../../config/env.js";
import { segmentsFor, toE164 } from "./provider.js";

/**
 * Twilio.
 *
 * Reaches Pakistani numbers and needs no local paperwork to start, which makes
 * it the one a school can actually test with today. It is also the expensive
 * option — priced per segment in US cents, where a local provider charges
 * paisas — so it suits a pilot and a demo rather than a school sending a
 * thousand absence alerts a morning. `gateway.js` is there for that.
 *
 * One Pakistan-specific trap: alphanumeric sender IDs are not deliverable here
 * without a registered mask, so `SMS_FROM` must be a Twilio number in E.164,
 * not a word like "SCHOOL". Set `SMS_MESSAGING_SERVICE_SID` instead and Twilio
 * picks the sender itself.
 */

const BASE = "https://api.twilio.com/2010-04-04";

const credentials = () =>
  Buffer.from(`${env.sms.twilio.accountSid}:${env.sms.twilio.authToken}`).toString("base64");

export const twilioProvider = {
  name: "twilio",

  send: async ({ to, text }) => {
    const { segments } = segmentsFor(text);

    const body = new URLSearchParams({
      To: toE164(to),
      Body: text,
      ...(env.sms.twilio.messagingServiceSid
        ? { MessagingServiceSid: env.sms.twilio.messagingServiceSid }
        : { From: env.sms.from }),
    });

    try {
      const res = await fetch(
        `${BASE}/Accounts/${encodeURIComponent(env.sms.twilio.accountSid)}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${credentials()}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body,
        }
      );

      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        /**
         * Twilio's own message is kept here, unlike the payment client's,
         * because it is the difference between "number is unreachable" and
         * "your account is out of credit" — and a school needs to know which.
         * It names no recipient, so there is nothing in it to leak.
         */
        return {
          delivered: false,
          reason: payload?.message ? `twilio: ${payload.message}` : `twilio: HTTP ${res.status}`,
          segments,
        };
      }

      return { delivered: true, id: payload?.sid, segments };
    } catch (err) {
      // DNS, TLS, a dropped connection. Never thrown onwards: see provider.js.
      return { delivered: false, reason: `twilio: ${err.message}`, segments };
    }
  },

  /**
   * Fetches the account itself — the cheapest call that proves the credentials
   * work, and it sends no message, so verifying costs nothing.
   */
  verify: async () => {
    try {
      const res = await fetch(
        `${BASE}/Accounts/${encodeURIComponent(env.sms.twilio.accountSid)}.json`,
        { headers: { Authorization: `Basic ${credentials()}` } }
      );
      if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
      const account = await res.json().catch(() => ({}));
      return { ok: true, detail: account?.status ? `account ${account.status}` : undefined };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  },
};
