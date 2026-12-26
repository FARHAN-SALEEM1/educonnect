/**
 * The web portal and the phone must arrive at the same number.
 *
 * The API sends no score. An `AiInsight` row carries a type, a message and a
 * severity, and the figure a guardian reads is what those add up to — so every
 * client works it out for itself, from its own copy of the arithmetic. There
 * are two copies: `frontend/src/adapters/legacy.js` and
 * `mobile/src/insight.ts`. The mobile one says in its own header "this mirrors
 * frontend/src/adapters/legacy.js; change one and change both", which until
 * now was a sentence in a comment and nothing more.
 *
 * A parent who opens the portal on the school's computer and the app on their
 * phone, about the same child, on the same afternoon, is reading one number
 * about one child. If the two copies drift, nothing anywhere complains: both
 * screens render happily, both look authoritative, and the parent is simply
 * told two different things — "On track" on one, "Needs support" on the other.
 *
 * So this runs both copies over the same inputs and requires them to agree. It
 * lives in the frontend because that is the copy more likely to be edited, and
 * `npm test` here is the run that gets used. Mobile's own behaviour is pinned
 * in `mobile/tests/insight.test.ts`.
 */

import { describe, it, expect } from "vitest";
import {
  aiScoreFrom as webScoreFrom,
  aiScoreLabel as webScoreLabel,
  toLegacyStudentFull,
} from "../src/adapters/legacy.js";
import {
  aiScoreFrom as appScoreFrom,
  aiScoreLabel as appScoreLabel,
  hasAnyMark as appHasAnyMark,
} from "../../mobile/src/insight.ts";

/** Named so a failure says which case, not just which index. */
const insightSets = {
  "nothing flagged": [],
  "one strength, flagged severe": [{ type: "STRENGTH", severity: 3 }],
  "one forecast, flagged severe": [{ type: "PREDICTION", severity: 3 }],
  "a concern needing attention": [{ type: "CONCERN", severity: 3 }],
  "a concern worth a look": [{ type: "CONCERN", severity: 2 }],
  "a concern that is information": [{ type: "CONCERN", severity: 1 }],
  "a concern past the top severity": [{ type: "CONCERN", severity: 4 }],
  "a concern with no severity sent": [{ type: "CONCERN" }],
  "a concern with a null severity": [{ type: "CONCERN", severity: null }],
  "a concern with no type sent": [{ severity: 3 }],
  "a strength and a concern together": [
    { type: "STRENGTH", severity: 3 },
    { type: "CONCERN", severity: 3 },
  ],
  "two concerns of mixed severity": [
    { type: "CONCERN", severity: 3 },
    { type: "CONCERN", severity: 2 },
  ],
  "enough concerns to go past zero": Array.from({ length: 11 }, () => ({
    type: "CONCERN",
    severity: 3,
  })),
};

describe("the score, both copies, same inputs", () => {
  for (const [name, insights] of Object.entries(insightSets)) {
    for (const hasMarks of [true, false]) {
      const marked = hasMarks ? "marked" : "unmarked";
      it(`agrees on ${name}, ${marked}`, () => {
        const web = webScoreFrom(insights, hasMarks);
        const app = appScoreFrom(insights, hasMarks);
        expect(app).toBe(web);
      });
    }
  }

  it("agrees when neither is told anything at all", () => {
    expect(appScoreFrom()).toBe(webScoreFrom());
  });
});

describe("the label, both copies, same inputs", () => {
  /** Every boundary, each side of it, plus the two that are not numbers. */
  const scores = [null, undefined, 0, 1, 59, 60, 61, 74, 75, 76, 89, 90, 91, 99, 100];

  for (const score of scores) {
    it(`agrees on ${score === undefined ? "undefined" : JSON.stringify(score)}`, () => {
      expect(appScoreLabel(score)).toBe(webScoreLabel(score));
    });
  }
});

/**
 * `hasAnyMark` cannot be compared directly: the two take different arguments
 * on purpose. The web copy reads the student as the API sends it, because its
 * own mapper rewrites an unmarked subject's score to 0 and reading the mapped
 * shape would call every child marked. The phone keeps the null and reads its
 * rows. Different inputs, and they must still reach the same verdict — so the
 * comparison is made where it matters, on the figure each screen prints.
 */
describe("whether a child counts as marked, by what each screen prints", () => {
  const cases = {
    "no subjects at all": [],
    "one unmarked subject": [{ name: "Physics", score: null }],
    "every subject unmarked": [
      { name: "Physics", score: null },
      { name: "Urdu", score: undefined },
    ],
    "one mark among blanks": [
      { name: "Physics", score: null },
      { name: "Urdu", score: 72 },
    ],
    "a single mark of zero": [{ name: "Physics", score: 0 }],
    "every subject marked": [
      { name: "Physics", score: 80 },
      { name: "Urdu", score: 65 },
    ],
  };

  const insights = [{ type: "CONCERN", severity: 3 }];

  for (const [name, subjects] of Object.entries(cases)) {
    it(`agrees on ${name}`, () => {
      const web = toLegacyStudentFull({ subjects, aiInsights: insights });
      const app = appScoreFrom(insights, appHasAnyMark(subjects));
      expect(app).toBe(web.aiScore);
      expect(appScoreLabel(app)).toBe(web.aiScoreLabel);
    });
  }
});

describe("the shared surface itself", () => {
  /** A rename on one side is drift too, and a silent one. */
  it("still has both copies of each shared helper", () => {
    for (const fn of [webScoreFrom, appScoreFrom, webScoreLabel, appScoreLabel, appHasAnyMark]) {
      expect(typeof fn).toBe("function");
    }
  });
});
