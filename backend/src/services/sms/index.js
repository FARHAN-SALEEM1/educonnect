import { env, KNOWN_SMS_PROVIDERS } from "../../config/env.js";
import { assertProviderShape, segmentsFor } from "./provider.js";
import { consoleProvider } from "./console.js";

/**
 * Selects the configured SMS gateway.
 *
 * `console` is the default and needs no configuration, so an install that
 * never sets any of this behaves exactly as it did before SMS existed: the
 * message is written to the log and reported as undelivered.
 *
 * Providers are registered lazily, as the payment ones are, so a misconfigured
 * gateway cannot break startup for a school that only wanted the register.
 */

const REGISTRY = {
  CONSOLE: async () => consoleProvider,
  TWILIO: async () => (await import("./twilio.js")).twilioProvider,
  GATEWAY: async () => (await import("./gateway.js")).gatewayProvider,
};

/**
 * env.js refuses to start production on an SMS_PROVIDER outside its list, so
 * a name present there and missing here would pass that check and then fail
 * at the first absence alert. Asserted at import, where it is a startup crash
 * in every environment rather than a silent gap in one.
 */
for (const name of KNOWN_SMS_PROVIDERS) {
  if (!REGISTRY[name.toUpperCase()]) {
    throw new Error(
      `SMS provider "${name}" is listed in config/env.js but not registered in services/sms/index.js`
    );
  }
}

let cached = null;

/** The active provider, memoised. */
export async function getSmsProvider() {
  if (cached) return cached;

  const key = String(env.sms.provider || "console").toUpperCase();
  const load = REGISTRY[key];

  if (!load) {
    throw new Error(
      `SMS_PROVIDER="${env.sms.provider}" is not a provider this build knows about. ` +
        `Known: ${Object.keys(REGISTRY).join(", ").toLowerCase()}.`
    );
  }

  cached = assertProviderShape(await load());
  return cached;
}

/** Test seam: swap the provider, and restore it afterwards. */
export function __setProviderForTests(provider) {
  cached = provider ? assertProviderShape(provider) : null;
}

/** True when a message can actually leave the building. */
export const smsEnabled = () =>
  String(env.sms.provider || "console").toUpperCase() !== "CONSOLE";

/**
 * Sends one message, and never throws.
 *
 * The guard order matters. A number this system did not validate must not
 * reach a gateway at all: `validators/common.js` accepts only eleven digits
 * beginning 03, but rows predate validators, arrive from CSV imports, and get
 * edited by hand in Studio. A provider handed "0300-1234567" either rejects it
 * at cost or, worse, silently delivers nowhere.
 */
export const sendSms = async ({ to, text }) => {
  const number = String(to ?? "").trim();

  if (!number) return { delivered: false, reason: "no-phone", segments: 0 };
  if (!/^03\d{9}$/.test(number)) {
    return { delivered: false, reason: "invalid-phone", segments: 0 };
  }
  if (!String(text ?? "").trim()) {
    return { delivered: false, reason: "empty-message", segments: 0 };
  }

  try {
    const provider = await getSmsProvider();
    return await provider.send({ to: number, text });
  } catch (err) {
    /**
     * Reached only if a provider breaks its own contract and throws, or if
     * selection itself fails on a bad SMS_PROVIDER. Either way the caller is
     * part-way through saving a register or running a billing cycle, and it
     * finishing matters more than the message.
     */
    console.error("[sms] provider threw instead of reporting a failure:", err.message);
    return { delivered: false, reason: "provider-error", segments: segmentsFor(text).segments };
  }
};

export { segmentsFor } from "./provider.js";
