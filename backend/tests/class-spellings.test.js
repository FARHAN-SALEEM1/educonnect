/**
 * One class, written five ways.
 *
 * A new school's first roster mixed "Grade 5", "grade 5", "Grade  5", "5" and
 * "Class 5" and the import accepted all five, because the near-miss check it
 * had compares each row against the spellings the school already uses and an
 * empty school has none. Five year groups of sixty appeared where one of three
 * hundred belonged, and nothing anywhere said so.
 */
import { describe, expect, it } from "vitest";
import { classFamily, describeClash, loose, spellingClashes } from "../src/utils/classNames.js";

describe("classFamily", () => {
  it("treats the ways a register names a year group as one", () => {
    const same = ["Grade 5", "grade 5", "Grade  5", "GRADE 5", "Class 5", "class 5", "5", "Std 5", "Standard 5"];
    const keys = new Set(same.map(classFamily));
    expect(keys.size, [...keys].join(" / ")).toBe(1);
  });

  it("keeps different year groups apart", () => {
    expect(classFamily("Grade 5")).not.toBe(classFamily("Grade 6"));
    expect(classFamily("Grade 5")).not.toBe(classFamily("Grade 5A"));
  });

  it("leaves a name that is a name alone", () => {
    // Nursery and KG are not "grade something" — folding them together would
    // merge two real, separate classes.
    expect(classFamily("Nursery")).toBe("nursery");
    expect(classFamily("KG")).toBe("kg");
    expect(classFamily("Prep")).toBe("prep");
    expect(new Set(["Nursery", "KG", "Prep"].map(classFamily)).size).toBe(3);
  });

  it("does not strip a word that only begins like one", () => {
    // "Classical Studies" is not "ical Studies".
    expect(classFamily("Classical")).toBe("classical");
    expect(classFamily("Gradework")).toBe("gradework");
  });

  it("does not strip the word when nothing follows it", () => {
    expect(classFamily("Grade")).toBe("grade");
    expect(classFamily("Class")).toBe("class");
  });

  it("ignores a leading zero a spreadsheet added", () => {
    expect(classFamily("05")).toBe(classFamily("5"));
    expect(classFamily("Grade 05")).toBe(classFamily("Grade 5"));
  });

  it("is empty for nothing", () => {
    expect(classFamily("")).toBe("");
    expect(classFamily(null)).toBe("");
    expect(classFamily(undefined)).toBe("");
  });
});

describe("spellingClashes", () => {
  it("says nothing about a file that spells each class one way", () => {
    expect(spellingClashes(["Grade 5", "Grade 5", "Grade 6", "Grade 6"])).toEqual([]);
  });

  it("finds the clash and counts each spelling", () => {
    const [clash] = spellingClashes(["Grade 5", "Grade 5", "grade 5", "5"]);
    expect(clash.total).toBe(4);
    expect(clash.spellings).toEqual([
      { value: "Grade 5", rows: 2 },
      { value: "5", rows: 1 },
      { value: "grade 5", rows: 1 },
    ]);
  });

  it("reports the busiest class first, so the worst is at the top", () => {
    const found = spellingClashes([
      "Grade 6", "grade 6",
      "Grade 5", "grade 5", "Grade 5", "Class 5", "5",
    ]);
    expect(found).toHaveLength(2);
    expect(found[0].total).toBe(5);
    expect(found[1].total).toBe(2);
  });

  it("does not report a class spelled one way as a clash of one", () => {
    const found = spellingClashes(["Grade 5", "Grade 5", "Grade 6", "grade 6"]);
    expect(found).toHaveLength(1);
    expect(found[0].spellings.map((s) => s.value).sort()).toEqual(["Grade 6", "grade 6"]);
  });

  it("ignores blanks rather than counting them as a spelling", () => {
    // A row with no class is already its own error; it must not also appear
    // here as a rival spelling.
    expect(spellingClashes(["Grade 5", "", null, undefined, "   ", "Grade 5"])).toEqual([]);
  });

  it("trims before comparing, since a spreadsheet pads", () => {
    expect(spellingClashes(["Grade 5", " Grade 5 ", "Grade 5"])).toEqual([]);
  });

  it("catches the eight-way roster that started this", () => {
    const rows = [];
    for (const spelling of ["Grade 5", "grade 5", "Grade  5", "5", "Class 5"]) {
      for (let i = 0; i < 60; i += 1) rows.push(spelling);
    }
    for (const spelling of ["Grade 6", "grade 6", "6"]) {
      for (let i = 0; i < 60; i += 1) rows.push(spelling);
    }
    const found = spellingClashes(rows);
    expect(found).toHaveLength(2);
    expect(found[0].spellings).toHaveLength(5);
    expect(found[0].total).toBe(300);
    expect(found[1].spellings).toHaveLength(3);
  });

  it("works on sections too, which clash the same way", () => {
    const [clash] = spellingClashes(["A", "a", "A ", "B"]);
    expect(clash.spellings.map((s) => s.value)).toEqual(["A", "a"]);
  });
});

describe("describeClash", () => {
  it("names every spelling, its count, and what to do", () => {
    const [clash] = spellingClashes(["Grade 5", "Grade 5", "grade 5", "5"]);
    const line = describeClash("grade", clash);
    expect(line).toContain('"Grade 5" on 2 rows');
    expect(line).toContain('"grade 5" on 1 row');
    expect(line).toContain('"5" on 1 row');
    expect(line).toContain("3 classes out of one");
    expect(line).toContain("Pick one spelling");
  });

it("names a difference that cannot be seen", () => {
    // "Grade  5" and "Grade 5" differ by one space, which HTML collapses — so
    // the notice read as two identical spellings with different counts.
    const [clash] = spellingClashes(["Grade 5", "Grade  5"]);
    const line = describeClash("grade", clash);
    expect(line).toContain("(with a double space)");
    expect(line.match(/"Grade {1,2}5"/g)).toHaveLength(2);
  });

    it("says row rather than rows for a single row", () => {
    const [clash] = spellingClashes(["Grade 5", "grade 5"]);
    expect(describeClash("grade", clash)).toContain('"Grade 5" on 1 row.');
  });
});

describe("loose, which this builds on", () => {
  it("still only normalises case and spacing", () => {
    // classFamily is the broader rule; loose must stay narrow, because the
    // existing near-miss check depends on it not folding "5" into "Grade 5".
    expect(loose("Grade  5")).toBe(loose("grade 5"));
    expect(loose("Class 5")).not.toBe(loose("Grade 5"));
  });
});
