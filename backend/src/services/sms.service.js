import { env } from "../config/env.js";
import { sendSms, segmentsFor, smsEnabled } from "./sms/index.js";

/**
 * Outbound SMS.
 *
 * The messages themselves, as distinct from how they travel — `sms/` owns the
 * gateways. The split matters because almost everything difficult here is
 * about wording and length rather than transport.
 *
 * Why SMS exists alongside email at all: the mailer already sends both of
 * these, and for a Pakistani school that is close to useless. Guardians do not
 * read email. An absence alert that arrives in an inbox nobody opens is the
 * same silent non-delivery this codebase keeps having to design against — the
 * school believes the parent was told, and the parent was not.
 *
 * Three rules shape every message below:
 *
 *  1. **One segment.** A school pays per segment and these go to every
 *     guardian at once, so 161 characters costs exactly twice what 160 does.
 *     Each template is built to fit, and `compose` reports what it came to.
 *
 *  2. **Plain Latin text only.** One Urdu character, one curly apostrophe
 *     pasted from Word, drops the whole message into UCS-2 where a segment
 *     holds 70 characters rather than 160. The parent app is translated and
 *     this is not, deliberately: an Urdu SMS costs a school more than twice as
 *     much per message, and that is the school's decision to make rather than
 *     a default to inherit. See `segmentsFor` in `sms/provider.js`.
 *
 *  3. **No marks, no amounts owed to a third party, nothing a stranger should
 *     not read.** A text message arrives on a lock screen in front of whoever
 *     is holding the phone, and it travels through a carrier in clear. Absence
 *     is a fact the guardian needs the same day; a fee total is a figure they
 *     have already been given. Neither is a result.
 */

/** Reported when nothing was sent, matching the mailer's shape. */
export const notSent = (reason) => ({ delivered: false, reason, segments: 0 });

/**
 * Turns a delivery reason into something a school can read.
 *
 * Phrased to sit inside a sentence rather than to open one, because that is
 * where it is used: "None were texted — no mobile number on file." Lower-casing
 * a finished sentence at the call site would turn SMS into sms, so the
 * fragments are written that way here instead.
 */
export const undeliveredReason = (reason) => {
  switch (reason) {
    case "sms-not-configured":
      return "no SMS gateway is configured";
    case "no-phone":
      return "no mobile number on file";
    case "invalid-phone":
      return "the mobile number on file is not a valid 03xxxxxxxxx number";
    case "empty-message":
      return "the message was empty";
    case "too-long":
      return `the message ran past ${env.sms.maxSegments} segments, so it was not sent`;
    case "provider-error":
      return "the SMS gateway failed unexpectedly";
    default:
      return reason || "an unknown reason";
  }
};

/** A given name, for a message with no room for a full one. */
const firstName = (full) => String(full ?? "").trim().split(/\s+/)[0] || "Your child";

/**
 * Keeps a school's own name from eating the message.
 *
 * "The Educators Boys Campus Township Lahore" is a real shape of Pakistani
 * school name and leaves nothing for the sentence. Truncated rather than
 * dropped: a guardian needs to know who is texting them, and an SMS carries no
 * sender a phone can resolve to a name.
 */
const asSender = (name) => {
  const clean = String(name ?? "School").trim();
  if (clean.length <= 24) return clean;

  const cut = clean.slice(0, 24);
  const lastSpace = cut.lastIndexOf(" ");

  /**
   * At a word boundary where there is one, so a guardian reads "The
   * Educators Boys" rather than "The Educators Boys Campu." — unless the
   * boundary falls so early that it leaves a fragment, in which case a hard
   * cut with a full stop at least looks deliberate.
   */
  return lastSpace >= 12 ? cut.slice(0, lastSpace) : `${cut.slice(0, 23)}.`;
};

/**
 * Sends, unless it would cost more than it is worth.
 *
 * The cap is the point. These are fan-out messages — one per guardian, three
 * hundred guardians — so a template that quietly grows to five segments turns
 * one absence sweep into fifteen hundred billed messages. Refusing is
 * recoverable; a bill is not.
 */
const compose = async ({ to, text }) => {
  const { segments, encoding, units } = segmentsFor(text);

  if (segments > env.sms.maxSegments) {
    console.warn(
      `[sms] not sending a ${segments}-segment message (${units} ${encoding} units, ` +
        `cap is ${env.sms.maxSegments}): ${text.slice(0, 60)}…`
    );
    return { delivered: false, reason: "too-long", segments };
  }

  return sendSms({ to, text });
};

/**
 * "Marked absent today."
 *
 * The one message that justifies the whole feature: a guardian who learns at
 * 9am that their child is not in class can do something about it, and one who
 * learns at 4pm cannot.
 *
 * `students` is the same array the mailer takes. Named while there is room for
 * it, because "your child was absent" to a guardian of four is not information.
 */
export const sendAbsenceAlertSms = ({ to, instituteName, date, students }) => {
  const names = (students ?? []).map((s) => firstName(s.name ?? s));
  const sender = asSender(instituteName);

  const who =
    names.length === 0
      ? "Your child"
      : names.length === 1
        ? names[0]
        : names.length === 2
          ? `${names[0]} and ${names[1]}`
          : `${names.length} of your children`;

  const verb = names.length === 1 || names.length === 0 ? "was" : "were";

  return compose({
    to,
    text:
      `${sender}: ${who} ${verb} marked absent on ${date}. ` +
      `Please contact the school if this is not expected.`,
  });
};

/**
 * "There is a challan outstanding."
 *
 * The total travels and the breakdown does not. A guardian with an unpaid
 * challan already holds it; what they need from a text is the reminder and a
 * figure to recognise, not an itemised ledger on a lock screen.
 */
export const sendFeeReminderSms = ({ to, instituteName, total }) => {
  const sender = asSender(instituteName);
  const amount = Number(total ?? 0).toLocaleString("en-PK");

  return compose({
    to,
    text:
      `${sender}: PKR ${amount} in school fees is outstanding. ` +
      `Please pay at the school office or check the parent portal.`,
  });
};

export { smsEnabled, segmentsFor };
