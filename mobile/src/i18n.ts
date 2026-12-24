/**
 * Urdu for the people who did not choose English.
 *
 * The web portal has had this since it was written; the phone did not, which
 * had it exactly backwards. A guardian at a desk could read the whole portal
 * in Urdu, and the same guardian on the phone — the device they actually open
 * at a school gate, and in most Pakistani households the only one they use —
 * got all of it in English. The translation existed. It just never reached
 * the screen the reader was holding.
 *
 * The wording is taken from `frontend/src/i18n.js` key for key wherever the
 * two products say the same thing, so a guardian who learns a word on one
 * does not have to learn a second word for it on the other. The two tables
 * are separate files in separate builds and can drift; when a phrase changes
 * on one side, it has to be changed on the other by hand.
 *
 * No i18n library, for the same reason the web has none: a dependency to look
 * up a hundred and sixty strings in a table would weigh more than the table.
 *
 * The layout is **not** flipped to RTL. React Native lays an Urdu run out
 * right-to-left inside itself whichever way the screen runs, so the words
 * read correctly without reversing every flex row in the app — and a
 * half-finished RTL flip reads far worse than a clean left-to-right screen
 * with Urdu in it. Same call as the web, for the same reason.
 */
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const UR: Record<string, string> = {
  // ── tabs and navigation ────────────────────────────────────────────────
  Dashboard: "ڈیش بورڈ",
  Attendance: "حاضری",
  Grades: "نتائج",
  Fees: "فیس",
  Messages: "پیغامات",
  Notices: "اعلانات",
  "Notice Board": "اعلانات",
  Timetable: "ٹائم ٹیبل",
  Profile: "پروفائل",
  "AI report": "اے آئی رپورٹ",
  MORE: "مزید",
  "Sign out": "سائن آؤٹ",

  // ── greeting ───────────────────────────────────────────────────────────
  "Good morning": "صبح بخیر",
  "Good afternoon": "دوپہر بخیر",
  "Good evening": "شام بخیر",

  // ── the dashboard's figures ────────────────────────────────────────────
  Average: "اوسط",
  "Across all subjects": "تمام مضامین میں",
  Roll: "رول نمبر",
  "AI insight": "اے آئی تجزیہ",
  "AI Score": "اے آئی اسکور",
  "Out of 100": "سو میں سے",
  "Nothing marked yet": "ابھی کچھ درج نہیں",
  Projected: "متوقع",
  "Across forecast subjects": "پیش گوئی والے مضامین میں",
  "ATTENDANCE THIS SESSION": "اس سیشن کی حاضری",
  "SCHOOL AT A GLANCE": "اسکول ایک نظر میں",
  "Fees due": "واجب الادا فیس",
  "Across your children": "آپ کے بچوں کی مجموعی",
  "Nothing outstanding": "کچھ واجب الادا نہیں",
  Unread: "غیر پڑھے",
  "Messages from the school": "اسکول کے پیغامات",
  "Every day marked this session": "اس سیشن کا ہر درج دن",
  "The week\u2019s lessons": "ہفتے کے اسباق",
  "Predictions and what to work on": "پیش گوئی اور کس پر محنت کرنی ہے",
  "Your details and password": "آپ کی تفصیل اور پاس ورڈ",
  "See the full AI report": "مکمل اے آئی رپورٹ دیکھیں",
  "Could not load the dashboard.": "ڈیش بورڈ لوڈ نہیں ہو سکا۔",
  "No children are linked to your account yet. Ask the school office to link them.":
    "آپ کے اکاؤنٹ سے ابھی کوئی بچہ منسلک نہیں۔ انہیں منسلک کرانے کے لیے اسکول دفتر سے رابطہ کریں۔",
  "No children are linked to your account yet.":
    "آپ کے اکاؤنٹ سے ابھی کوئی بچہ منسلک نہیں۔",
  // The number goes where Urdu puts it, not where English does.
  "{n} of {v} days": "{v} میں سے {n} دن",

  // ── attendance ─────────────────────────────────────────────────────────
  present: "حاضر",
  absent: "غیر حاضر",
  late: "تاخیر",
  leave: "رخصت",
  PRESENT: "حاضر",
  ABSENT: "غیر حاضر",
  LATE: "تاخیر",
  LEAVE: "رخصت",
  Rate: "شرح",
  "Days marked": "درج شدہ دن",
  "This session": "اس سیشن میں",
  "EVERY DAY MARKED": "ہر درج شدہ دن",
  "A late arrival still counts as attended": "دیر سے آنا بھی حاضری شمار ہوتا ہے",
  "No attendance has been marked for this child yet.":
    "اس بچے کی ابھی کوئی حاضری درج نہیں ہوئی۔",
  "Could not load attendance.": "حاضری لوڈ نہیں ہو سکی۔",

  // Weekdays, as the timetable API spells them.
  Monday: "پیر",
  Tuesday: "منگل",
  Wednesday: "بدھ",
  Thursday: "جمعرات",
  Friday: "جمعہ",
  Saturday: "ہفتہ",
  Sunday: "اتوار",
  TODAY: "آج",
  "Period {n}": "پیریڈ {n}",

  // ── marks ──────────────────────────────────────────────────────────────
  "OVERALL AVERAGE": "مجموعی اوسط",
  "Across every subject with marks recorded": "ہر اس مضمون میں جس کے نمبر درج ہیں",
  "Pull down to refresh": "تازہ کرنے کے لیے نیچے کھینچیں",
  "No marks have been recorded yet. They appear here as soon as a teacher enters them.":
    "ابھی کوئی نمبر درج نہیں ہوئے۔ استاد کے درج کرتے ہی یہاں آ جائیں گے۔",
  "Could not load the result card.": "رزلٹ کارڈ لوڈ نہیں ہو سکا۔",
  "Predicted next:": "اگلی متوقع کارکردگی:",

  // ── fees ───────────────────────────────────────────────────────────────
  Paid: "ادا شدہ",
  Pending: "باقی",
  Overdue: "میعاد گزر چکی",
  Due: "آخری تاریخ",
  "Paid this year": "اس سال ادا شدہ",
  "Still due": "ابھی واجب الادا",
  "Payable at the school office": "اسکول دفتر میں قابلِ ادائیگی",
  "No fee challans have been issued yet.": "ابھی کوئی فیس چالان جاری نہیں ہوا۔",
  "Could not load the fee challans.": "فیس چالان لوڈ نہیں ہو سکے۔",

  // The statuses as the API spells them, which is what the badge prints.
  PAID: "ادا شدہ",
  PENDING: "باقی",
  OVERDUE: "میعاد گزر چکی",
  WAIVED: "معاف شدہ",
  "{n} still due": "{n} ابھی واجب الادا",
  "includes {n} late fee": "{n} تاخیری فیس شامل ہے",

  // ── timetable ──────────────────────────────────────────────────────────
  "Every class your children sit in": "ہر کلاس جس میں آپ کے بچے بیٹھتے ہیں",
  "No teacher assigned": "کوئی استاد مقرر نہیں",
  "No timetable has been published for your children\u2019s classes yet.":
    "آپ کے بچوں کی کلاسوں کا ابھی ٹائم ٹیبل جاری نہیں ہوا۔",
  "Could not load the timetable.": "ٹائم ٹیبل لوڈ نہیں ہو سکا۔",

  // ── the AI report ──────────────────────────────────────────────────────
  "Academic standing": "تعلیمی حیثیت",
  "PER-SUBJECT PREDICTIONS": "ہر مضمون کی پیش گوئی",
  "WHAT THE ENGINE NOTICED": "تجزیے میں کیا سامنے آیا",
  Now: "موجودہ",
  Predicted: "متوقع",
  Steady: "برقرار",
  "No forecast": "کوئی پیش گوئی نہیں",
  "Not marked yet": "ابھی درج نہیں",
  "No subjects are enrolled for this child yet.": "اس بچے کا ابھی کوئی مضمون درج نہیں۔",
  "Nothing flagged. Insights appear once marks and attendance build up.":
    "کوئی تشویش نہیں۔ نمبر اور حاضری جمع ہونے پر تجزیہ یہاں آئے گا۔",
  "Could not load the AI report.": "اے آئی رپورٹ لوڈ نہیں ہو سکی۔",

  "100 less one deduction per concern": "سو میں سے، ہر تشویش پر ایک کٹوتی",
  "Now {n}%": "موجودہ {n}%",
  "Mean of {n} forecast subject": "{n} پیش گوئی والے مضمون کی اوسط",
  "Mean of {n} forecast subjects": "{n} پیش گوئی والے مضامین کی اوسط",
  General: "عام",
  // Severity, as src/insight.ts labels it.
  "NEEDS ATTENTION": "توجہ درکار",
  WATCH: "نظر رکھیں",
  INFO: "معلومات",
  // Standings, which arrive from the API in English.
  "No marks recorded yet": "ابھی کوئی نمبر درج نہیں",
  Excellent: "بہترین",
  "On track": "درست سمت میں",
  "Needs support": "مدد درکار",
  "At risk": "خطرے میں",

  // ── messages ───────────────────────────────────────────────────────────
  "Nothing unread": "کوئی غیر پڑھا پیغام نہیں",
  "Send reply": "جواب بھیجیں",
  "Sending\u2026": "بھیجا جا رہا ہے…",
  "Sent.": "بھیج دیا گیا۔",
  "Write a reply\u2026": "اپنا جواب یہاں لکھیں…",
  "No messages yet. Anything sent to you appears here.":
    "ابھی کوئی پیغام نہیں۔ آپ کو بھیجا گیا ہر پیغام یہاں آئے گا۔",
  "Could not load your messages.": "آپ کے پیغامات لوڈ نہیں ہو سکے۔",
  "Could not send that reply.": "جواب نہیں بھیجا جا سکا۔",
  You: "آپ",
  To: "بنام",
  "{n} unread": "{n} غیر پڑھے",

  // ── the notice board ───────────────────────────────────────────────────
  ACADEMIC: "تعلیمی",
  EVENT: "تقریب",
  FINANCE: "مالیات",
  GENERAL: "عام",
  URGENT: "فوری",
  "Pinned \u00b7 ": "نمایاں · ",
  "Nothing on the board for you right now.": "ابھی آپ کے لیے کوئی اعلان نہیں۔",
  "Could not load the notice board.": "اعلانات لوڈ نہیں ہو سکے۔",

  // ── the profile screen ─────────────────────────────────────────────────
  "YOUR DETAILS": "آپ کی تفصیل",
  PASSWORD: "پاس ورڈ",
  LANGUAGE: "زبان",
  "Full name": "پورا نام",
  Phone: "فون",
  Parent: "والد / سرپرست",
  "Save details": "تفصیل محفوظ کریں",
  "Saving\u2026": "محفوظ ہو رہا ہے…",
  Saved: "محفوظ ہو گیا",
  "Not saved": "محفوظ نہیں ہوا",
  "Your details have been updated.": "آپ کی تفصیل اپ ڈیٹ ہو گئی۔",
  "Current password": "موجودہ پاس ورڈ",
  "New password": "نیا پاس ورڈ",
  "Confirm new password": "نیا پاس ورڈ دوبارہ",
  "Change password": "پاس ورڈ تبدیل کریں",
  "Changing\u2026": "تبدیل ہو رہا ہے…",
  "Password changed": "پاس ورڈ تبدیل ہو گیا",
  "Not changed": "تبدیل نہیں ہوا",
  "The new password and its confirmation do not match.":
    "نیا پاس ورڈ اور اس کی تصدیق آپس میں نہیں ملتے۔",
  "Any other device signed in to this account has been signed out.":
    "اس اکاؤنٹ میں سائن اِن ہر دوسرا آلہ سائن آؤٹ کر دیا گیا ہے۔",
  "Please try again.": "دوبارہ کوشش کریں۔",
  "Could not load your profile.": "آپ کی پروفائل لوڈ نہیں ہو سکی۔",

  "The school office changes your email address \u2014 it is how you sign in.":
    "آپ کا ای میل پتہ اسکول دفتر تبدیل کرتا ہے — اسی سے آپ سائن اِن کرتے ہیں۔",
  "Changing this signs out every other device using this account.":
    "اسے تبدیل کرنے پر اس اکاؤنٹ والے باقی تمام آلات سائن آؤٹ ہو جائیں گے۔",

  // ── how long ago something happened ────────────────────────────────────
  "just now": "ابھی ابھی",
  "{n}m ago": "{n} منٹ پہلے",
  "{n}h ago": "{n} گھنٹے پہلے",
  "{n}d ago": "{n} دن پہلے",

  // ── the result card ────────────────────────────────────────
  "Result Card": "رزلٹ کارڈ",
  "See the full result card": "مکمل رزلٹ کارڈ دیکھیں",
  "Marks, attendance and position": "نمبر، حاضری اور پوزیشن",
  "No result card to show yet.": "ابھی دکھانے کے لیے کوئی رزلٹ کارڈ نہیں۔",
  "Whole year": "پورا سال",
  // The three terms every school starts with. A school that renames one gets
  // its own word back, in whatever it typed, which is right.
  "First Term": "پہلا ٹرم",
  "Mid Term": "نصف سالانہ",
  "Final Term": "سالانہ",
  GRADE: "گریڈ",
  POSITION: "پوزیشن",
  PASSED: "کامیاب",
  "NOT PASSED": "ناکام",
  "{n} of {v} subjects passed": "{v} میں سے {n} مضامین میں کامیاب",
  "pass mark {n}%": "پاس نمبر {n}%",
  SUBJECTS: "مضامین",
  "No marks were recorded for this period.": "اس مدت کے لیے کوئی نمبر درج نہیں ہوئے۔",
  "from {n} assessments": "{n} ٹیسٹ سے",
  "from {n} assessment": "{n} ٹیسٹ سے",
  "not marked": "درج نہیں",
  "Outstanding for this period": "اس مدت کے واجب الادا",
  Issued: "جاری کردہ",
};

const KEY = "educonnect.lang";

export type Lang = "en" | "ur";

let lang: Lang = "en";

/**
 * Whose screen this is.
 *
 * Messages, Notices and Profile are one screen each, shared by the guardian's
 * app and the teacher's. The choice of language is stored per phone, not per
 * account, so without this a guardian picking Urdu would hand it to the
 * teacher who signs in on the same handset afterwards — and the teacher never
 * asked for it and has no switch to turn it off, because the switch lives on
 * the guardian's side.
 *
 * The web has the same split and solves it by translating the parent portal
 * and nothing else. This is that rule, enforced in one place instead of
 * remembered at every call.
 */
let viewerIsParent = false;

/**
 * Where the choice is kept.
 *
 * On a phone, the device keystore — the only store this app already carries,
 * and not worth a dependency of its own for one short string.
 *
 * On web, `localStorage`, which `src/api.ts` deliberately refuses for the
 * refresh token. That refusal is about what the token is: a seven-day
 * credential any injected script could read and replay. A language is not a
 * secret, nothing can be done with it, and keeping it in memory instead
 * meant a guardian who chose Urdu got English again on the next reload.
 * Treating the two the same would have been consistency for its own sake.
 */
const store = {
  native: Platform.OS !== "web",
  memory: null as string | null,

  async get() {
    if (!this.native) {
      try {
        return globalThis.localStorage?.getItem(KEY) ?? this.memory;
      } catch {
        return this.memory;
      }
    }
    try {
      return await SecureStore.getItemAsync(KEY);
    } catch {
      return this.memory;
    }
  },
  async set(value: string) {
    this.memory = value;
    if (!this.native) {
      try {
        globalThis.localStorage?.setItem(KEY, value);
      } catch {
        // A browser with storage switched off still keeps it for this run.
      }
      return;
    }
    try {
      await SecureStore.setItemAsync(KEY, value);
    } catch {
      // Remembering the choice for this run is better than losing it twice.
    }
  },
};

/**
 * The language actually in force, which is not the same as the one chosen.
 *
 * A teacher signed in on a phone where a guardian chose Urdu is owed English,
 * so this folds the choice and the viewer together. Everything downstream
 * reads this rather than `lang`, which also means React sees a value that
 * changes when a teacher signs in — subscribing to `lang` alone would hand
 * the same string back and the screen would never repaint.
 */
const effective = (): Lang => (lang === "ur" && viewerIsParent ? "ur" : "en");

const listeners = new Set<(l: Lang) => void>();
const announce = () => {
  const now = effective();
  listeners.forEach((fn) => fn(now));
};

/**
 * Read the stored choice before the first screen is drawn.
 *
 * The web reads `localStorage` synchronously, so its very first render is
 * already in the right language. Every store a phone has is asynchronous, so
 * this is awaited alongside the session restore while the splash is still up —
 * otherwise a guardian who chose Urdu would watch their dashboard come up in
 * English and change under them a moment later.
 */
export const loadLang = async () => {
  const stored = await store.get();
  if (stored === "ur" || stored === "en") lang = stored;
  announce();
};

export const getLang = () => effective();

/** What the reader picked, regardless of whether they are owed it. */
export const getChoice = () => lang;

export const setLang = (next: Lang) => {
  if (next === lang) return;
  lang = next;
  announce();
  void store.set(next);
};

export const setViewerIsParent = (yes: boolean) => {
  if (yes === viewerIsParent) return;
  viewerIsParent = yes;
  announce();
};

export const subscribeLang = (fn: (l: Lang) => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** The phrase, in whichever language this reader is owed. */
export const t = (s: string) =>
  effective() === "ur" && UR[s] !== undefined ? UR[s] : s;

/** A phrase with a number in it, placed where the language puts it. */
export const tn = (key: string, n: number | string) => t(key).split("{n}").join(String(n));

/** A phrase with two values in it — `{n}` and `{v}`. */
export const tv = (key: string, n: number | string, v: number | string) =>
  t(key).split("{n}").join(String(n)).split("{v}").join(String(v));

/**
 * Subscribes a component to the choice, so switching repaints the screen
 * rather than waiting for the next unrelated render. Returns the language
 * because React needs *something* to change to re-run the component at all;
 * `t` itself always reads the current value and is correct regardless.
 */
export const useLang = () => {
  const [current, setCurrent] = useState<Lang>(effective);
  useEffect(() => subscribeLang(setCurrent), []);
  return current;
};

/** Every key that has an Urdu translation — used by the coverage test. */
export const urduKeys = () => Object.keys(UR);
