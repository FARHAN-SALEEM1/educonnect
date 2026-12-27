/**
 * The browser's copy of how a roster is read, held to the same table.
 *
 * ⚠ These cases are deliberately the same as `backend/tests/import-tidy.test.js`
 * and `backend/tests/class-spellings.test.js`. There is no shared package, so
 * this table is the whole guarantee that the preview in the import modal and
 * the server that decides agree with each other. A value added on one side
 * belongs on the other.
 *
 * What they protect: the preview used to apply the single-field rules to a
 * whole spreadsheet, so a real roster arrived with most of its rows marked red
 * — and nobody presses Import past that, whatever the modal says about the
 * checks being a preview rather than a gate.
 */
import { describe, expect, it } from "vitest";
import {
  classFamily,
  describeClash,
  loose,
  readDate,
  spellingClashes,
  tidyPhone,
} from "../src/utils/importTidy.js";

describe("tidyPhone", () => {
  it("strips the punctuation a register is written with", () => {
    for (const written of [
      "0300-1234567",
      "0300 1234567",
      "0300 123 4567",
      "(0300) 1234567",
      "0300.1234567",
      " 0300-123-4567 ",
    ]) {
      expect(tidyPhone(written), written).toEqual({ value: "03001234567", changed: true });
    }
  });

  it("reads a country code as the leading zero it stands in for", () => {
    for (const written of ["+923001234567", "0092 300 1234567", "+92 300 123 4567", "923001234567"]) {
      expect(tidyPhone(written), written).toEqual({ value: "03001234567", changed: true });
    }
  });

  it("restores a leading zero the spreadsheet ate", () => {
    expect(tidyPhone("3001234567")).toEqual({ value: "03001234567", changed: true });
  });

  it("leaves a number that was already right alone", () => {
    expect(tidyPhone("03001234567")).toEqual({ value: "03001234567", changed: false });
  });

  it("passes blank and missing straight through", () => {
    expect(tidyPhone("")).toEqual({ value: "", changed: false });
    expect(tidyPhone(null)).toEqual({ value: null, changed: false });
    expect(tidyPhone(undefined)).toEqual({ value: undefined, changed: false });
  });

  it("does not turn a landline or a typo into a mobile", () => {
    // Tidying must leave these for the validator to refuse, in the preview
    // exactly as on the server.
    expect(tidyPhone("042-3576-1234").value).toBe("04235761234");
    expect(tidyPhone("0300-12345").value).toBe("030012345");
    expect(/^03\d{9}$/.test(tidyPhone("ask his mother").value)).toBe(false);
  });
});

describe("readDate", () => {
  it("takes the stored format unchanged", () => {
    expect(readDate("2014-06-15")).toEqual({ value: "2014-06-15", form: "iso" });
  });

  it("reads the day-first forms a school writes", () => {
    for (const written of ["15/06/2014", "15-06-2014", "15.06.2014"]) {
      expect(readDate(written), written).toEqual({ value: "2014-06-15", form: "dayFirst" });
    }
  });

  it("reads a named month whichever side it sits", () => {
    for (const written of ["15-Jun-2014", "15 June 2014", "15/jun/2014", "June 15, 2014"]) {
      expect(readDate(written).value, written).toBe("2014-06-15");
    }
  });

  it("lets the file settle which number is the day", () => {
    expect(readDate("06/15/2014")).toEqual({ value: "2014-06-15", form: "monthFirst" });
  });

  it("says so when it had to choose", () => {
    expect(readDate("03/04/2014")).toEqual({ value: "2014-04-03", form: "assumedDayFirst" });
  });

  it("refuses a day that does not exist", () => {
    for (const written of ["31/02/2014", "30/02/2014", "32/01/2014", "15/13/2014", "31/11/2014", "15/15/2014"]) {
      expect(readDate(written), written).toEqual({ value: null, form: "invalid" });
    }
  });

  it("reads year-first with slashes, and Excel's bare serial", () => {
    expect(readDate("2014/06/15")).toEqual({ value: "2014-06-15", form: "yearFirst" });
    expect(readDate("41805")).toEqual({ value: "2014-06-15", form: "excelSerial" });
  });

  it("does not read a roll number as a date", () => {
    expect(readDate("1234").value).toBeNull();
    expect(readDate("99999").value).toBeNull();
  });

  it("treats blank as nothing rather than as invalid", () => {
    // The preview must not mark a child with no birthday as a problem row.
    for (const blank of ["", "   ", null, undefined]) {
      expect(readDate(blank), String(blank)).toEqual({ value: null, form: "blank" });
    }
  });

  it("refuses prose", () => {
    expect(readDate("don't know").value).toBeNull();
  });
});

describe("classFamily and spellingClashes", () => {
  it("treats the ways a register names a year group as one", () => {
    const same = ["Grade 5", "grade 5", "Grade  5", "GRADE 5", "Class 5", "class 5", "5", "Std 5", "Standard 5"];
    expect(new Set(same.map(classFamily)).size).toBe(1);
  });

  it("keeps different year groups, and real names, apart", () => {
    expect(classFamily("Grade 5")).not.toBe(classFamily("Grade 6"));
    expect(new Set(["Nursery", "KG", "Prep"].map(classFamily)).size).toBe(3);
    expect(classFamily("Classical")).toBe("classical");
    expect(classFamily("Grade")).toBe("grade");
  });

  it("ignores a leading zero a spreadsheet added", () => {
    expect(classFamily("Grade 05")).toBe(classFamily("Grade 5"));
  });

  it("says nothing about a file that spells each class one way", () => {
    expect(spellingClashes(["Grade 5", "Grade 5", "Grade 6", "Grade 6"])).toEqual([]);
    expect(spellingClashes(["Grade 5", " Grade 5 ", "Grade 5"])).toEqual([]);
    expect(spellingClashes(["Grade 5", "", null, undefined, "   ", "Grade 5"])).toEqual([]);
  });

  it("finds the clash, counts each spelling and puts the busiest first", () => {
    const found = spellingClashes(["Grade 6", "grade 6", "Grade 5", "grade 5", "Grade 5", "Class 5", "5"]);
    expect(found).toHaveLength(2);
    expect(found[0].total).toBe(5);
    expect(found[1].total).toBe(2);
  });

  it("catches the eight-way roster that started this", () => {
    const rows = [];
    for (const spelling of ["Grade 5", "grade 5", "Grade  5", "5", "Class 5"]) {
      for (let i = 0; i < 60; i += 1) rows.push(spelling);
    }
    const [clash] = spellingClashes(rows);
    expect(clash.spellings).toHaveLength(5);
    expect(clash.total).toBe(300);
  });

  it("works on sections too", () => {
    const [clash] = spellingClashes(["A", "a", "A ", "B"]);
    expect(clash.spellings.map((s) => s.value)).toEqual(["A", "a"]);
  });

  it("words the clash the way the server words it", () => {
    const [clash] = spellingClashes(["Grade 5", "Grade 5", "grade 5", "5"]);
    const line = describeClash("grade", clash);
    expect(line).toContain('"Grade 5" on 2 rows');
    expect(line).toContain('"grade 5" on 1 row');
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

    it("keeps loose narrow, as the server's is", () => {
    expect(loose("Grade  5")).toBe(loose("grade 5"));
    expect(loose("Class 5")).not.toBe(loose("Grade 5"));
  });
});
