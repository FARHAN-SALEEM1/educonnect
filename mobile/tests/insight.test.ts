/**
 * The figures a guardian reads about their own child.
 *
 * None of this comes from the API. An `AiInsight` row carries a type, a
 * message and a severity; the score, the label, the projection and the
 * severity wording are all worked out on the device. So a mistake here is not
 * a rendering glitch — it is the phone telling a parent something false about
 * their child, in a voice that sounds like the school's.
 *
 * The parity with the web portal's copy is enforced separately, in
 * `frontend/tests/score-parity.test.js`, which runs both copies over the same
 * inputs. This file pins what this copy does.
 */

import { describe, it, expect } from "vitest";
import {
  hasAnyMark,
  aiScoreFrom,
  aiScoreLabel,
  projectedAverage,
  severityLabel,
  classKey,
  type SubjectRow,
} from "../src/insight";

const subject = (over: Partial<SubjectRow> = {}): SubjectRow => ({
  name: "Physics",
  ...over,
});

describe("has this child been marked at all", () => {
  it("says no for a child with no subjects", () => {
    expect(hasAnyMark([])).toBe(false);
    expect(hasAnyMark()).toBe(false);
  });

  it("says no when every subject is unmarked", () => {
    expect(hasAnyMark([subject({ score: null }), subject({ score: undefined })])).toBe(false);
  });

  it("says yes on one mark among many blanks", () => {
    expect(
      hasAnyMark([subject({ score: null }), subject({ score: 72 }), subject({ score: null })])
    ).toBe(true);
  });

  /**
   * The whole point of the module. A child who sat the paper and scored
   * nothing has been marked; a child nobody has marked has not. Collapse the
   * two and an unmarked child is reported at zero, which is a far worse claim
   * than "no marks yet" — and it is the claim a parent would act on.
   */
  it("treats a score of zero as a mark, because it is one", () => {
    expect(hasAnyMark([subject({ score: 0 })])).toBe(true);
  });
});

describe("the score the phone shows", () => {
  it("is withheld, not invented, when there are no marks", () => {
    expect(aiScoreFrom([{ type: "CONCERN", severity: 3 }], false)).toBeNull();
    expect(aiScoreFrom([], false)).toBeNull();
  });

  it("starts at 100 for a marked child with nothing flagged", () => {
    expect(aiScoreFrom([], true)).toBe(100);
    expect(aiScoreFrom([])).toBe(100);
  });

  it("docks 10 for a concern needing attention and 5 for one worth a look", () => {
    expect(aiScoreFrom([{ type: "CONCERN", severity: 3 }], true)).toBe(90);
    expect(aiScoreFrom([{ type: "CONCERN", severity: 2 }], true)).toBe(95);
    expect(aiScoreFrom([{ type: "CONCERN", severity: 4 }], true)).toBe(90);
  });

  it("docks nothing for information, or for a severity it was not sent", () => {
    expect(aiScoreFrom([{ type: "CONCERN", severity: 1 }], true)).toBe(100);
    expect(aiScoreFrom([{ type: "CONCERN" }], true)).toBe(100);
  });

  /** Being told what a child is good at must not read as a problem. */
  it("charges nothing for a strength or a forecast, however severe", () => {
    expect(aiScoreFrom([{ type: "STRENGTH", severity: 3 }], true)).toBe(100);
    expect(aiScoreFrom([{ type: "PREDICTION", severity: 3 }], true)).toBe(100);
    expect(
      aiScoreFrom(
        [
          { type: "STRENGTH", severity: 3 },
          { type: "CONCERN", severity: 3 },
        ],
        true
      )
    ).toBe(90);
  });

  it("stops at zero rather than going negative", () => {
    const eleven = Array.from({ length: 11 }, () => ({ type: "CONCERN", severity: 3 }));
    expect(aiScoreFrom(eleven, true)).toBe(0);
  });
});

describe("the words beside the score", () => {
  it("says there are no marks when there is no score", () => {
    expect(aiScoreLabel(null)).toBe("No marks recorded yet");
    expect(aiScoreLabel(undefined)).toBe("No marks recorded yet");
  });

  /**
   * Zero is falsy, so a `!score` check here would tell the guardian of the
   * worst-off child in the school that no marks had been recorded.
   */
  it("does not mistake a score of zero for no score", () => {
    expect(aiScoreLabel(0)).toBe("At risk");
  });

  it.each([
    [100, "Excellent"],
    [90, "Excellent"],
    [89, "On track"],
    [75, "On track"],
    [74, "Needs support"],
    [60, "Needs support"],
    [59, "At risk"],
  ])("reads %i as %s", (score, label) => {
    expect(aiScoreLabel(score)).toBe(label);
  });
});

describe("the projection", () => {
  it("is withheld when the engine has forecast nothing", () => {
    expect(projectedAverage([])).toBeNull();
    expect(projectedAverage()).toBeNull();
    expect(projectedAverage([subject({ score: 80, predicted: null })])).toBeNull();
  });

  it("averages the forecasts and rounds to a whole mark", () => {
    expect(projectedAverage([subject({ predicted: 80 }), subject({ predicted: 85 })])).toBe(83);
    expect(projectedAverage([subject({ predicted: 80 }), subject({ predicted: 81 })])).toBe(81);
  });

  /**
   * An unforecast subject counted at its current mark would drag the
   * projection towards today's figure and make the engine look more certain
   * than it is. It is left out instead.
   */
  it("leaves an unforecast subject out rather than counting today's mark", () => {
    expect(
      projectedAverage([
        subject({ name: "Urdu", score: 40, predicted: null }),
        subject({ name: "Maths", score: 90, predicted: 90 }),
      ])
    ).toBe(90);
  });
});

describe("how a concern is worded", () => {
  it.each([
    [3, "NEEDS ATTENTION"],
    [4, "NEEDS ATTENTION"],
    [2, "WATCH"],
    [1, "INFO"],
    [undefined, "INFO"],
  ])("calls severity %s %s", (severity, label) => {
    expect(severityLabel(severity)).toBe(label);
  });
});

describe("telling one of a teacher's classes from another", () => {
  /**
   * A subject is one database row however many sections take it, so a teacher
   * who has English with both 6 A and 6 B gets the same `subjectId` twice.
   * Keyed on it, React warned about duplicate keys; compared on it, the class
   * pickers lit up two chips at once and the teacher could not tell which
   * register they were about to mark.
   */
  it("separates two sections taking the same subject", () => {
    const a = classKey({ subjectId: "subj-eng", grade: "6", section: "A" });
    const b = classKey({ subjectId: "subj-eng", grade: "6", section: "B" });
    expect(a).not.toBe(b);
  });

  it("gives one class the same key every time", () => {
    expect(classKey({ subjectId: "subj-eng", grade: "6", section: "A" })).toBe(
      classKey({ subjectId: "subj-eng", grade: "6", section: "A" })
    );
  });

  it("does not collide two classes that are missing different fields", () => {
    expect(classKey({ grade: "6", section: "A" })).not.toBe(
      classKey({ grade: "6", subjectId: "A" })
    );
  });
});
