/**
 * Which class, and in what order the pile comes out.
 *
 * These back the end-of-term sheet, where a school prints every card in a
 * room at once. Both are ordering problems, and ordering is the kind of thing
 * that looks right on seven children and is obviously wrong on forty.
 */
import { describe, expect, it } from "vitest";
import { classRoll, classRollup } from "../src/App.jsx";

const child = (name, grade, section, rollNo, status = "active") => ({
  id: `${name}-${rollNo}`, name, grade, section, rollNo, status,
});

describe("classRollup", () => {
  it("counts each class once", () => {
    const rows = classRollup([
      child("A", "Grade 5", "A", "1"),
      child("B", "Grade 5", "A", "2"),
      child("C", "Grade 5", "B", "3"),
    ]);
    expect(rows).toEqual([
      { key: "Grade 5|A", grade: "Grade 5", section: "A", n: 2 },
      { key: "Grade 5|B", grade: "Grade 5", section: "B", n: 1 },
    ]);
  });

  it("orders the grades the way a school counts", () => {
    // Plain string order puts Grade 10 between Grade 1 and Grade 2, which
    // reads in the picker as though the product cannot count.
    const rows = classRollup([
      child("a", "Grade 10", "A", "1"),
      child("b", "Grade 2", "A", "2"),
      child("c", "Grade 1", "A", "3"),
      child("d", "Grade 9", "A", "4"),
    ]);
    expect(rows.map((r) => r.grade)).toEqual(["Grade 1", "Grade 2", "Grade 9", "Grade 10"]);
  });

  it("orders sections within a grade", () => {
    const rows = classRollup([
      child("a", "Grade 5", "C", "1"),
      child("b", "Grade 5", "A", "2"),
      child("c", "Grade 5", "B", "3"),
    ]);
    expect(rows.map((r) => r.section)).toEqual(["A", "B", "C"]);
  });

  it("leaves out anyone who is not currently enrolled", () => {
    // A graduated or transferred child already has their card; they are not
    // in today's pile, and counting them would promise a card that is not
    // built.
    const rows = classRollup([
      child("here", "Grade 5", "A", "1"),
      child("gone", "Grade 5", "A", "2", "graduated"),
      child("moved", "Grade 5", "A", "3", "transferred"),
      child("off", "Grade 5", "A", "4", "inactive"),
    ]);
    expect(rows).toEqual([{ key: "Grade 5|A", grade: "Grade 5", section: "A", n: 1 }]);
  });

  it("does not invent a class for a child who has none", () => {
    // A blank grade is its own bucket rather than being folded into a real
    // class — better an obvious empty row than a child printed into Grade 5.
    const rows = classRollup([child("x", "", "", "1"), child("y", "Grade 5", "A", "2")]);
    expect(rows.map((r) => r.key)).toEqual(["|", "Grade 5|A"]);
  });

  it("survives nothing at all", () => {
    expect(classRollup([])).toEqual([]);
    expect(classRollup(null)).toEqual([]);
    expect(classRollup(undefined)).toEqual([]);
  });
});

describe("classRoll", () => {
  const school = [
    child("Zainab", "Grade 5", "A", "10"),
    child("Ahmed", "Grade 5", "A", "2"),
    child("Bilal", "Grade 5", "A", "1"),
    child("Other", "Grade 5", "B", "1"),
    child("Older", "Grade 6", "A", "1"),
    child("Left", "Grade 5", "A", "3", "graduated"),
  ];

  it("returns only that class", () => {
    expect(classRoll(school, "Grade 5|A").map((s) => s.name)).toEqual(["Bilal", "Ahmed", "Zainab"]);
  });

  it("orders by roll number as a number, not as text", () => {
    // Roll 10 belongs after roll 2, which string order gets backwards — and a
    // pile of forty cards out of register order is a pile somebody re-sorts
    // by hand.
    const order = classRoll(school, "Grade 5|A").map((s) => s.rollNo);
    expect(order).toEqual(["1", "2", "10"]);
  });

  it("falls back to the name when roll numbers tie or are missing", () => {
    const rows = classRoll([
      child("Sana", "Grade 5", "A", ""),
      child("Ali", "Grade 5", "A", ""),
      child("Hina", "Grade 5", "A", null),
    ], "Grade 5|A");
    expect(rows.map((s) => s.name)).toEqual(["Ali", "Hina", "Sana"]);
  });

  it("leaves out anyone no longer enrolled", () => {
    expect(classRoll(school, "Grade 5|A").map((s) => s.name)).not.toContain("Left");
  });

  it("is empty for no class and for a class nobody is in", () => {
    expect(classRoll(school, "")).toEqual([]);
    expect(classRoll(school, null)).toEqual([]);
    expect(classRoll(school, "Grade 9|Z")).toEqual([]);
    expect(classRoll(null, "Grade 5|A")).toEqual([]);
  });

  it("agrees with the count the picker showed", () => {
    // The picker promises "40 students" and the button promises "Build 40
    // cards"; those two numbers come from different functions and must not be
    // able to disagree.
    for (const row of classRollup(school)) {
      expect(classRoll(school, row.key), row.key).toHaveLength(row.n);
    }
  });
});
