import { z } from "zod";

/**
 * What a validation failure says when the field did not say it itself.
 *
 * Zod 4 rewrote its default messages into developer English. Where Zod 3 said
 * "Required", Zod 4 says:
 *
 *     Invalid input: expected string, received undefined
 *
 * That is a fine thing to read in a stack trace and a bad thing to show a
 * parent who left the password box empty. The messages are not buried either
 * — `validate()` passes them straight out as the `errors` array of a 422, and
 * both portals render them under the field.
 *
 * Roughly two hundred fields across the eight schema files are declared with a
 * bare `z.string()` / `z.coerce.number()` and no message of their own, because
 * for most of them "this one is required" is the only thing there is to say.
 * Writing two hundred messages by hand would be two hundred chances to write
 * one that drifts from the field it describes. A fallback that derives the
 * sentence from the field's own name cannot drift.
 *
 * This is a FALLBACK, not an override. Zod consults it only when the schema
 * supplied no message, so every hand-written message in the validators — and
 * there are many, several of them carrying a worked example — still wins. A
 * `customError` that returns `undefined` declines, and Zod falls through to
 * its own default, which is the right answer for the issue kinds below that
 * this map deliberately does not touch.
 */

/**
 * Field names the derived sentence would get wrong. Abbreviations the rule
 * cannot expand, and `...Url` fields where the person filling the form is
 * picking a picture, not typing an address.
 */
const NAMES = {
  rollNo: "Roll number",
  dob: "Date of birth",
  cnic: "CNIC",
  avatarUrl: "Profile picture",
  photoUrl: "Photo",
  approxStudents: "Number of students",
  obtained: "Marks obtained",
  dayOfWeek: "Day",
};

/** `studentId` -> "Student", `bloodGroup` -> "Blood group", `isActive` -> "Active". */
const fieldName = (path) => {
  const last = [...path].reverse().find((p) => typeof p === "string");
  if (!last) return "This field";
  if (NAMES[last]) return NAMES[last];

  const singular = last
    .replace(/Ids$/, "s")
    .replace(/Id$/, "")
    // `isActive` reads as "Active" on a form; nobody labels a checkbox "Is active".
    .replace(/^is([A-Z])/, "$1");
  const spaced = (singular || last)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** How to name the kind of value a field wanted, in words. */
const EXPECTED = {
  string: "text",
  number: "a number",
  bigint: "a number",
  boolean: "true or false",
  date: "a date",
  array: "a list",
  object: "a set of fields",
};

/** Plural for "Select at least one ___": `studentIds` -> "student". */
const singularOf = (path) => fieldName(path).toLowerCase().replace(/s$/, "");

const describe = (issue) => {
  const field = fieldName(issue.path ?? []);

  switch (issue.code) {
    case "invalid_type": {
      // A missing field and a field of the wrong shape are different mistakes.
      if (issue.input === undefined || issue.input === null) return `${field} is required`;
      const want = EXPECTED[issue.expected];
      return want ? `${field} must be ${want}` : undefined;
    }

    case "too_small": {
      const min = Number(issue.minimum);
      if (issue.origin === "array") {
        return min <= 1
          ? `Select at least one ${singularOf(issue.path ?? [])}`
          : `Select at least ${min} of them`;
      }
      if (issue.origin === "string") {
        return min <= 1
          ? `${field} is required`
          : `${field} must be at least ${min} characters`;
      }
      if (issue.origin === "number" || issue.origin === "int") {
        return `${field} must be ${min} or more`;
      }
      return undefined;
    }

    case "too_big": {
      const max = Number(issue.maximum);
      if (issue.origin === "array") return `That is more than ${max} at a time`;
      if (issue.origin === "string") return `${field} must be at most ${max} characters`;
      if (issue.origin === "number" || issue.origin === "int") {
        return `${field} must be ${max} or less`;
      }
      return undefined;
    }

    case "invalid_value": {
      // An enum. Listing the accepted values is more use than naming the type,
      // and these are short lists — roles, terms, statuses, blood groups.
      const values = issue.values ?? [];
      if (!values.length || values.length > 12) return undefined;
      return `${field} must be one of: ${values.join(", ")}`;
    }

    case "unrecognized_keys": {
      // Reachable on the routes declared `.strict()`. Zod's own wording is
      // "Unrecognized key(s) in object: 'amount'"; naming the field the way
      // every other message here does reads better, and on a payment route the
      // whole point is that the sender sees their mistake.
      const keys = issue.keys ?? [];
      if (!keys.length) return undefined;
      return keys.length === 1
        ? `"${keys[0]}" is not a field on this request`
        : `These are not fields on this request: ${keys.join(", ")}`;
    }

    // Deliberately not handled, so Zod's own wording stands:
    //   invalid_format   — regex and email checks, which already carry
    //                      hand-written messages with a worked example
    //   not_multiple_of, invalid_union, custom
    default:
      return undefined;
  }
};

/**
 * Applied once, to the whole process. Importing this module for its side
 * effect is enough; `validate.js` and `common.js` both do, which between them
 * covers the server, the scripts and a test that imports a schema directly.
 */
z.config({
  customError: (issue) => {
    try {
      return describe(issue);
    } catch {
      // A bad message must never be worse than no message.
      return undefined;
    }
  },
});

export { fieldName };
