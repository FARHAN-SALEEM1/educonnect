/**
 * The contract every SMS gateway implements.
 *
 * Which gateway a Pakistani school actually uses is not a decision this code
 * gets to make. Twilio works from here but charges in dollars per message;
 * local bulk providers charge in paisas but every one of them has a different
 * API, and most want a sender ID ("mask") registered with the PTA before they
 * will deliver anything. So nothing above this line names a gateway — it talks
 * only in `send({ to, text })` — and adding another is one file plus a row of
 * config, not a change to attendance or fees.
 *
 * A provider must:
 *
 *   name          → the value of SMS_PROVIDER it satisfies.
 *
 *   send({ to, text })
 *                 → { delivered, reason?, id?, segments? }
 *
 *                   `to` is the number exactly as this system stores it:
 *                   eleven digits beginning 03, because `validators/common.js`
 *                   accepts nothing else. A provider that needs E.164 or a
 *                   bare country code converts it itself — see `toE164` and
 *                   `toLocalWithCountry` below. Doing it here rather than in
 *                   the caller means a provider can never be handed a shape
 *                   it did not ask for.
 *
 *                   MUST NOT THROW. A guardian's message failing cannot be
 *                   allowed to fail the register the teacher was saving, or
 *                   the billing run that triggered it. Report the failure in
 *                   `reason` and let the caller record it.
 *
 *   verify()      → { ok, reason? }   (optional)
 *                   Can we reach the gateway and sign in to it? Separate from
 *                   `send` for the same reason the mailer separates them:
 *                   `send` swallows everything, so a wrong password and a
 *                   rejected number look identical from outside. `npm run
 *                   sms:verify` asks the narrower question.
 */

/** Every field a provider module must supply. */
export const REQUIRED_METHODS = ["send"];

/**
 * Fails at startup rather than at the first absence alert, which is the worst
 * possible moment to find out a provider is half-written.
 */
export const assertProviderShape = (provider) => {
  if (!provider?.name) throw new Error("SMS provider is missing a name");
  const missing = REQUIRED_METHODS.filter((m) => typeof provider[m] !== "function");
  if (missing.length) {
    throw new Error(`SMS provider "${provider.name}" is missing: ${missing.join(", ")}`);
  }
  return provider;
};

/** `03001234567` → `+923001234567`. */
export const toE164 = (local) => `+92${String(local).replace(/^0/, "")}`;

/** `03001234567` → `923001234567`. What most local gateways expect. */
export const toLocalWithCountry = (local) => `92${String(local).replace(/^0/, "")}`;

/**
 * How many messages the school will be charged for.
 *
 * A school pays per segment, not per send, so this is a cost figure and not a
 * curiosity. The arithmetic is the GSM-03.38 one: plain Latin text fits 160
 * characters in a single segment and 153 per segment once it is split, because
 * concatenation spends seven bytes of each segment on a header saying which
 * part it is.
 *
 * Anything outside that alphabet — one Urdu character, one curly quote pasted
 * from Word, one emoji — forces the whole message into UCS-2, where a segment
 * holds 70 characters, or 67 when split. One stray character can therefore
 * double a school's bill for every message it sends, which is the reason this
 * function exists rather than a length check.
 */
const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
  "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

/** These cost two GSM characters each: an escape, then the character. */
const GSM_EXTENDED = "^{}\\[~]|€";

export const segmentsFor = (text) => {
  const body = String(text ?? "");

  let units = 0;
  let gsmSafe = true;

  for (const char of body) {
    if (GSM_BASIC.includes(char)) units += 1;
    else if (GSM_EXTENDED.includes(char)) units += 2;
    else {
      gsmSafe = false;
      break;
    }
  }

  if (!gsmSafe) {
    // UCS-2 counts 16-bit code units, so an astral character costs two.
    const unicodeUnits = body.length;
    return {
      encoding: "ucs2",
      units: unicodeUnits,
      segments: unicodeUnits <= 70 ? 1 : Math.ceil(unicodeUnits / 67),
    };
  }

  return {
    encoding: "gsm7",
    units,
    segments: units <= 160 ? 1 : Math.ceil(units / 153),
  };
};
