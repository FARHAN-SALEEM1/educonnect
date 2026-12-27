/**
 * The roster a school actually sends.
 *
 * These are not invented edge cases. Every phone format below appeared in the
 * first realistic import test of this path, which rejected four rows in five,
 * and every date format is one Excel produces on a machine set to Pakistan.
 */
import { describe, expect, it } from "vitest";
import { describeTidying, readDate, tidyPhone } from "../src/utils/importTidy.js";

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
    // A phone column formatted as a number loses it, every time.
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

  it("does not invent a number out of something that is not one", () => {
    // Tidying must not turn rubbish into a plausible number — the validator
    // after it has to still be able to refuse this.
    const { value } = tidyPhone("ask his mother");
    expect(value).toBe("askhismother");
    expect(/^03\d{9}$/.test(value)).toBe(false);
  });

  it("does not quietly fix a number of the wrong length", () => {
    // Nine digits is a typo, not a format. It must reach the validator as one.
    expect(tidyPhone("0300-12345").value).toBe("030012345");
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
    for (const written of ["15-Jun-2014", "15 June 2014", "15/jun/2014"]) {
      expect(readDate(written), written).toEqual({ value: "2014-06-15", form: "namedMonth" });
    }
    expect(readDate("June 15, 2014")).toEqual({ value: "2014-06-15", form: "namedMonth" });
  });

  it("lets the file settle which number is the day", () => {
    // 15 cannot be a month, so this is day-first whatever the convention is.
    expect(readDate("15/06/2014").form).toBe("dayFirst");
    // and 15 cannot be a month here either, so this one is month-first.
    expect(readDate("06/15/2014")).toEqual({ value: "2014-06-15", form: "monthFirst" });
  });

  it("says so when it had to choose", () => {
    // 03/04/2014 is the 3rd of April here and the 4th of March elsewhere.
    // Either reading is a guess, so the guess is labelled rather than hidden.
    const read = readDate("03/04/2014");
    expect(read).toEqual({ value: "2014-04-03", form: "assumedDayFirst" });
  });

  it("refuses a day that does not exist", () => {
    for (const written of ["31/02/2014", "30/02/2014", "32/01/2014", "15/13/2014", "31/11/2014"]) {
      expect(readDate(written), written).toEqual({ value: null, form: "invalid" });
    }
  });

  it("refuses a pair that cannot be a date either way round", () => {
    expect(readDate("15/15/2014")).toEqual({ value: null, form: "invalid" });
  });

  it("reads year-first with slashes", () => {
    expect(readDate("2014/06/15")).toEqual({ value: "2014-06-15", form: "yearFirst" });
  });

  it("reads the bare number an export leaves behind", () => {
    // Excel's own serial for 15 June 2014, which is what a date column becomes
    // when the export forgets the column was a date.
    expect(readDate("41805")).toEqual({ value: "2014-06-15", form: "excelSerial" });
  });

  it("does not read a roll number as a date", () => {
    // 1234 would be 1903 — a number in the wrong column must stay an error.
    expect(readDate("1234")).toEqual({ value: null, form: "invalid" });
    expect(readDate("99999")).toEqual({ value: null, form: "invalid" });
  });

  it("treats blank as nothing rather than as invalid", () => {
    // A missing birthday is allowed; it must not become a row-level error.
    expect(readDate("")).toEqual({ value: null, form: "blank" });
    expect(readDate("   ")).toEqual({ value: null, form: "blank" });
    expect(readDate(null)).toEqual({ value: null, form: "blank" });
  });

  it("refuses prose", () => {
    expect(readDate("don't know")).toEqual({ value: null, form: "invalid" });
  });

  it("stores the day the file meant, not the day the server is on", () => {
    // Midnight UTC, like every other date in the product — a server behind
    // UTC must not name the day before. See utils/dates.js.
    const { value } = readDate("01/01/2015");
    expect(value).toBe("2015-01-01");
    expect(new Date(`${value}T00:00:00.000Z`).getUTCDate()).toBe(1);
  });
});

describe("describeTidying", () => {
  it("says nothing about a file that needed nothing", () => {
    expect(describeTidying({ phones: 0, dates: 0, assumedDayFirst: 0 })).toBeNull();
    expect(describeTidying()).toBeNull();
  });

  it("names what it changed", () => {
    const line = describeTidying({ phones: 180, dates: 240, assumedDayFirst: 0 });
    expect(line).toContain("180 phone numbers");
    expect(line).toContain("240 dates");
  });

  it("flags the dates it had to guess at, and says to check them", () => {
    const line = describeTidying({ phones: 0, dates: 12, assumedDayFirst: 4 });
    expect(line).toContain("4 of those");
    expect(line).toContain("day/month/year");
    expect(line).toMatch(/birthdays/);
  });

  it("counts one of a thing as one", () => {
    expect(describeTidying({ phones: 1, dates: 1, assumedDayFirst: 1 })).toContain("1 phone number");
    expect(describeTidying({ phones: 1, dates: 1, assumedDayFirst: 1 })).toContain("1 date ");
    expect(describeTidying({ phones: 0, dates: 1, assumedDayFirst: 1 })).toContain("was taken");
  });
});
