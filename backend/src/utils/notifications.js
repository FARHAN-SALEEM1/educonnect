/**
 * Per-institute notification preferences.
 *
 * These were toggle switches in the UI that controlled nothing. They now
 * gate the corresponding action server-side, so turning one off actually
 * stops the notification rather than just moving a switch.
 *
 * Stored as JSON on Institute so adding a preference needs no migration.
 */

export const NOTIFICATION_PREFS = [
  {
    key: "feeReminders",
    label: "Fee reminders to parents",
    description:
      "Sends guardians a reminder listing their unpaid invoices \u2014 in the portal, by email, and by SMS where a gateway is configured.",
    default: true,
    // What actually checks this, so the UI can say so plainly.
    controls: "POST /api/fees/remind",
  },
  {
    key: "attendanceAlerts",
    label: "Attendance alerts",
    description:
      "Tells a guardian the same day their child is marked absent \u2014 in the portal, by email, and by SMS where a gateway is configured.",
    default: true,
    controls: "Marking a student absent",
  },
  /**
   * "Email notices to parents" used to sit here, and it controlled nothing.
   *
   * Nothing in the codebase read the key: publishing a notice sends no email
   * and creates no message. An admin who turned it on believed guardians had
   * been told about a holiday, an exam date or a fee deadline, and they had
   * not — which is exactly the failure this file was written to end.
   *
   * Removed rather than implemented. Notices already reach guardians in the
   * parent portal, and an email path added now could not be verified: there
   * are no SMTP credentials, so it would ship as a second promise nobody had
   * watched work. Add it back the day a `sendNotice` exists in
   * `email.service.js` and something calls it.
   */
  {
    key: "welcomeEmails",
    label: "Welcome emails",
    description: "Emails sign-in details when a teacher or parent account is created.",
    default: true,
    controls: "Creating a teacher or parent",
  },
];

const DEFAULTS = Object.fromEntries(NOTIFICATION_PREFS.map((p) => [p.key, p.default]));

/** Merges stored settings over the defaults, ignoring unknown keys. */
export const notificationSettings = (institute) => {
  const stored = institute?.notificationSettings ?? {};
  const result = { ...DEFAULTS };
  for (const { key } of NOTIFICATION_PREFS) {
    if (typeof stored[key] === "boolean") result[key] = stored[key];
  }
  return result;
};

/** Is this notification enabled for the institute? Defaults win when unset. */
export const notificationEnabled = (institute, key) => notificationSettings(institute)[key] ?? false;

/** Validates an incoming patch, returning only known boolean keys. */
export const sanitizeNotificationSettings = (input) => {
  const clean = {};
  for (const { key } of NOTIFICATION_PREFS) {
    if (typeof input?.[key] === "boolean") clean[key] = input[key];
  }
  return clean;
};
