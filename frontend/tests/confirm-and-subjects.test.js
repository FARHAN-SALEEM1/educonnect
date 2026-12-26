import { describe, it, expect } from "vitest";
import { splitConfirmText } from "../src/App.jsx";
import { readSubjectList, toLegacyTeacher } from "../src/adapters/legacy.js";

/**
 * Both halves of this file guard a change that is invisible until the day it
 * matters, so each one pins the failing case rather than the happy one.
 */

describe("the question an in-app confirmation asks", () => {
  /**
   * Replacing window.confirm meant the messages, written as one string with
   * blank lines in them, had to keep reading the same way once a dialog drew
   * them as a heading and paragraphs.
   */
  it("reads the question as the heading and the rest as paragraphs", () => {
    const { title, paragraphs } = splitConfirmText(
      'Delete "Sports Day"?\n\nIt will disappear for every teacher and parent who can currently see it.\n\nThis cannot be undone.'
    );
    expect(title).toBe('Delete "Sports Day"?');
    expect(paragraphs).toEqual([
      "It will disappear for every teacher and parent who can currently see it.",
      "This cannot be undone.",
    ]);
  });

  it("keeps a one-line question whole, with nothing under it", () => {
    const { title, paragraphs } = splitConfirmText("Archive Grade 6 A?");
    expect(title).toBe("Archive Grade 6 A?");
    expect(paragraphs).toEqual([]);
  });

  /**
   * The host renders `title` into the dialog's heading unconditionally. A
   * nullish message must therefore still produce a string, or the heading
   * renders the word "undefined" at a school.
   */
  it("survives a message that was never passed", () => {
    expect(splitConfirmText(undefined)).toEqual({ title: "", paragraphs: [] });
  });
});

describe("naming the subjects a teacher takes", () => {
  it("says a subject once, however many sections it is taught to", () => {
    expect(
      readSubjectList([
        { name: "Mathematics", grade: "Grade 6" },
        { name: "Mathematics", grade: "Grade 6" },
      ])
    ).toBe("Mathematics");
  });

  it("writes a list the way a person would say it", () => {
    expect(
      readSubjectList([{ name: "Urdu" }, { name: "Biology" }, { name: "Islamiat" }])
    ).toBe("Urdu, Biology and Islamiat");
  });

  /**
   * The reason this function exists.
   *
   * A school that has promoted a class has last year's Mathematics and this
   * year's on its books at the same time, usually with the same teacher. The
   * name on its own made two subjects look like one, so the dashboard told a
   * teacher with two that they had one. Deduplicating by name alone fails
   * this; deduplicating by identity and qualifying the clash passes it.
   */
  it("tells two subjects of the same name apart by their grade", () => {
    expect(
      readSubjectList([
        { name: "Mathematics", grade: "Grade 5" },
        { name: "Mathematics", grade: "Grade 6" },
      ])
    ).toBe("Mathematics · Grade 5 and Mathematics · Grade 6");
  });

  it("leaves an unambiguous name unqualified, so nothing changes for most schools", () => {
    expect(
      readSubjectList([
        { name: "Mathematics", grade: "Grade 6" },
        { name: "Physics", grade: "Grade 6" },
      ])
    ).toBe("Mathematics and Physics");
  });

  it("still names a subject whose grade was never recorded", () => {
    expect(readSubjectList([{ name: "Mathematics" }, { name: "Mathematics" }])).toBe("Mathematics");
  });

  it("carries the disambiguation through to the teacher a portal reads", () => {
    const t = toLegacyTeacher({
      id: "t1",
      name: "Sana Qureshi",
      subjects: [
        { id: "s1", name: "Mathematics", grade: "Grade 5" },
        { id: "s2", name: "Mathematics", grade: "Grade 6" },
      ],
    });
    expect(t.subjectLabel).toBe("Mathematics · Grade 5 and Mathematics · Grade 6");
  });
});
