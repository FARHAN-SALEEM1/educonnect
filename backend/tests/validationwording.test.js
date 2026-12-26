import { describe, it, expect } from "vitest";
import { z } from "zod";
import "../src/validators/messages.js";
import { emailField, phone } from "../src/validators/common.js";
import { createStudentSchema, importStudentsSchema } from "../src/validators/people.schema.js";
import { createAssessmentSchema } from "../src/validators/academic.schema.js";

/**
 * Zod 4's own default for a missing field is
 * "Invalid input: expected string, received undefined", which is a sentence
 * for a developer, not for a parent who left a box empty. validators/
 * messages.js supplies the fallback wording. These tests exist because that
 * wording is what a school actually reads, and because a fallback that
 * silently stops applying would never fail anything else.
 */

const firstFor = (schema, input, field) => {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  const issue = result.error.issues.find((i) => i.path.join(".") === field);
  expect(issue, `no issue for ${field}`).toBeDefined();
  return issue.message;
};

describe("what a validation failure says", () => {
  it("names the field instead of naming the type", () => {
    expect(firstFor(createStudentSchema, {}, "name")).toBe("Name is required");
    expect(firstFor(createStudentSchema, {}, "section")).toBe("Section is required");
  });

  it("never leaks Zod's developer wording to a form", () => {
    const messages = createStudentSchema.safeParse({}).error.issues.map((i) => i.message);
    expect(messages.length).toBeGreaterThan(0);
    for (const m of messages) {
      expect(m).not.toMatch(/Invalid input/i);
      expect(m).not.toMatch(/expected \w+, received/i);
      expect(m).not.toMatch(/undefined|null|NaN/);
    }
  });

  it("expands the abbreviations a derived name would get wrong", () => {
    // "Roll no is required" is what the plain rule produces. A school's form
    // says Roll Number.
    expect(firstFor(createStudentSchema, {}, "rollNo")).toBe("Roll number is required");
  });

  it("distinguishes a missing field from one of the wrong shape", () => {
    expect(emailField.safeParse(undefined).error.issues[0].message).toBe("Email is required");
    expect(emailField.safeParse(12345).error.issues[0].message).toBe("Email must be text");
  });

  it("asks for one of a list rather than naming a type", () => {
    const message = firstFor(createStudentSchema, { name: "Ayesha", grade: "5", section: "A", rollNo: "1", gender: "wrong" }, "gender");
    expect(message).toMatch(/must be one of:/);
    expect(message).toMatch(/Male, Female, Other/);
  });

  it("says select at least one, not 'array too small'", () => {
    const message = firstFor(importStudentsSchema, { rows: [] }, "rows");
    expect(message).toMatch(/at least one row|has no rows/i);
  });

  // The point of a fallback is that it yields. Several validators carry
  // hand-written messages with a worked example in them; those are better than
  // anything a rule could derive and must not be replaced.
  it("leaves a message the schema wrote for itself alone", () => {
    expect(phone.safeParse("+923001234567").error.issues[0].message).toMatch(/\+92/);
    expect(emailField.safeParse("a@b").error.issues[0].message).toMatch(/for example/);
    expect(firstFor(importStudentsSchema, { rows: new Array(2001).fill({}) }, "rows")).toMatch(/2000 rows/);
  });

  it("applies to a schema that never imports common.js", () => {
    // z.config() is process-wide, so a schema built anywhere gets the wording.
    const standalone = z.object({ bloodGroup: z.string() });
    expect(standalone.safeParse({}).error.issues[0].message).toBe("Blood group is required");
  });

  it("keeps a coerced number readable", () => {
    // z.coerce.number() turns a missing field into NaN, so the issue's input is
    // not undefined. "must be a number" is the honest thing to say there.
    expect(firstFor(createAssessmentSchema, {}, "total")).toMatch(/Total must be a number|Total is required/);
  });
});
