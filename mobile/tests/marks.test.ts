import { describe, expect, it } from "vitest";
import { savedMarksNote } from "../src/marks";

/**
 * A teacher must be able to tell "I entered this" from "I overwrote this".
 *
 * The API corrects a repeated mark rather than adding a second one, so the
 * screen that says "recorded" either way is the one place where a quiet
 * overwrite stays quiet. Every branch below exists because the sentence has
 * to carry that distinction, and because "0 marks recorded, and 3 replaced"
 * is not a sentence a teacher should have to parse.
 */

describe("savedMarksNote", () => {
  it("says recorded when all of them are new", () => {
    expect(savedMarksNote(3, 0)).toBe("Saved. 3 marks recorded.");
  });

  it("says replaced, and nothing about zero, when all of them already existed", () => {
    expect(savedMarksNote(0, 3)).toBe(
      "Saved. 3 marks replaced — they were already recorded for this term."
    );
  });

  it("names both when a sheet is part new and part correction", () => {
    expect(savedMarksNote(2, 1)).toBe("Saved. 2 marks recorded, and 1 replaced.");
  });

  it("counts one mark as a mark", () => {
    expect(savedMarksNote(1, 0)).toBe("Saved. 1 mark recorded.");
    expect(savedMarksNote(0, 1)).toBe(
      "Saved. 1 mark replaced — it was already recorded for this term."
    );
  });

  it("never claims a correction when there was none", () => {
    // The whole point: silence about a replacement is the failure mode.
    expect(savedMarksNote(5, 0)).not.toMatch(/replaced/);
    expect(savedMarksNote(0, 5)).toMatch(/replaced/);
    expect(savedMarksNote(1, 5)).toMatch(/replaced/);
  });
});
