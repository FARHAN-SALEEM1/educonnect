import { env } from "../../config/env.js";
import { segmentsFor, toE164, toLocalWithCountry } from "./provider.js";

/**
 * Any local bulk-SMS gateway, described by configuration rather than by code.
 *
 * There is no single Pakistani SMS API to implement. Every provider — the
 * carriers' own services and the resellers alike — exposes some variation of
 * "GET or POST a URL with a username, a key, a number and a message", and they
 * disagree about every field name in that sentence. Writing one of them into
 * this file would make the others a code change, which is precisely what
 * `provider.js` exists to avoid.
 *
 * So the shape is configuration: the URL, the method, which field carries the
 * number, which carries the text, what the number should look like, and
 * whatever fixed credentials the provider wants alongside. A school switching
 * provider edits `.env`.
 *
 * The important setting is the last one. Local gateways very often answer
 * HTTP 200 and put the failure in the body — "ERROR: Invalid username",
 * "insufficient balance", a bare `0` — so status alone cannot be trusted.
 * Without `SMS_GATEWAY_SUCCESS_CONTAINS` a school with an empty account would
 * be told every reminder was delivered, which is the exact silent success this
 * product keeps having to design against. Unset, this provider still trusts
 * the status, but says so once at startup.
 */

/** The recipient, in whichever of the three shapes the provider asked for. */
const addressed = (to) => {
  switch (env.sms.gateway.numberFormat) {
    case "e164":
      return toE164(to);
    case "local":
      return String(to);
    case "country":
    default:
      return toLocalWithCountry(to);
  }
};

/** Credentials and other fixed values, parsed from a query-string blob. */
const fixedParams = () => Object.fromEntries(new URLSearchParams(env.sms.gateway.params));

/**
 * Did the gateway actually accept it?
 *
 * With a marker configured, the body must contain it. The comparison is
 * case-insensitive because providers are not consistent about it even between
 * their own endpoints.
 */
const accepted = (body) => {
  const marker = env.sms.gateway.successContains;
  if (!marker) return true;
  return String(body).toLowerCase().includes(marker.toLowerCase());
};

export const gatewayProvider = {
  name: "gateway",

  send: async ({ to, text }) => {
    const { segments } = segmentsFor(text);

    const fields = {
      ...fixedParams(),
      [env.sms.gateway.toField]: addressed(to),
      [env.sms.gateway.textField]: text,
      ...(env.sms.gateway.fromField && env.sms.from
        ? { [env.sms.gateway.fromField]: env.sms.from }
        : {}),
    };

    try {
      let res;

      if (env.sms.gateway.method === "GET") {
        const url = new URL(env.sms.gateway.url);
        for (const [key, value] of Object.entries(fields)) {
          url.searchParams.set(key, value);
        }
        res = await fetch(url, { method: "GET" });
      } else if (env.sms.gateway.format === "json") {
        res = await fetch(env.sms.gateway.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(fields),
        });
      } else {
        res = await fetch(env.sms.gateway.url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams(fields),
        });
      }

      const body = await res.text().catch(() => "");

      if (!res.ok) {
        return { delivered: false, reason: `gateway: HTTP ${res.status}`, segments };
      }

      if (!accepted(body)) {
        /**
         * Trimmed, because some gateways echo the whole request back — the
         * recipient's number and the message text included — and that is not
         * something to copy into a response or an audit row.
         */
        const hint = body.trim().slice(0, 120).replace(/\s+/g, " ");
        return { delivered: false, reason: `gateway rejected it: ${hint}`, segments };
      }

      return { delivered: true, segments };
    } catch (err) {
      return { delivered: false, reason: `gateway: ${err.message}`, segments };
    }
  },

  /**
   * There is no shared "check credentials" call across these providers, and
   * guessing one would be worse than admitting there is none: a GET to the
   * send endpoint without a number is as likely to send something as it is to
   * validate anything. So this reports reachability only, and says so.
   */
  verify: async () => {
    try {
      const url = new URL(env.sms.gateway.url);
      const res = await fetch(url.origin, { method: "HEAD" });
      return {
        ok: true,
        detail: `host reachable (HTTP ${res.status}); credentials are not checked — only a real send proves those`,
      };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  },
};
