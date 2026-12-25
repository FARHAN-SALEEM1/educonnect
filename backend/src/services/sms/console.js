import { segmentsFor } from "./provider.js";

/**
 * The provider used when no gateway is configured.
 *
 * Writes what would have been sent to the log and reports it as undelivered —
 * `delivered: false`, with a reason that says why. Reporting it as sent would
 * be the worst of both worlds: a school would see "reminders sent to 240
 * guardians" in the UI and nothing would have left the building.
 *
 * This is the same arrangement the mailer uses for a missing SMTP host, and it
 * exists for the same reason: development, the test suite and every demo work
 * with no account anywhere, and an absent gateway can never be the reason a
 * teacher cannot save a register.
 *
 * The segment count is logged because it is the only place to see, before
 * paying for anything, what a message would actually cost — a template that
 * quietly runs to 161 characters costs twice what it looks like.
 */
export const consoleProvider = {
  name: "console",

  send: async ({ to, text }) => {
    const { segments, encoding, units } = segmentsFor(text);

    // The number is masked. This log is read over shoulders and pasted into
    // issues, and a guardian's mobile number has no business in either.
    const masked = `${String(to).slice(0, 5)}xxxxxx`;

    console.log(
      `[sms] would send to ${masked} — ${units} ${encoding} units, ` +
        `${segments} segment${segments === 1 ? "" : "s"}:\n      ${text}`
    );

    return { delivered: false, reason: "sms-not-configured", segments };
  },

  verify: async () => ({ ok: false, reason: "sms-not-configured" }),
};
