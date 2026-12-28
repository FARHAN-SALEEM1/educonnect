import { describe, it, expect } from "vitest";
import { weightedMean } from "../src/utils/scores.js";

/**
 * The portals have to reach the same figure as the result card, or a parent
 * reads two answers to one question on one screen. These are the cases that
 * told them apart.
 */
describe("combining a child's subjects in the browser", () => {
  const unequal = [
    { score: 50, pred: 50, outOf: 100 }, // Mathematics, 50 out of 100
    { score: 100, pred: 100, outOf: 50 }, // Islamiat, 50 out of 50
  ];

  it("weighs a subject by the marks it was scored out of", () => {
    // 100 marks out of 150. Averaging 50% and 100% would say 75%.
    expect(weightedMean(unequal)).toBe(67);
  });

  it("reaches the same answer for the projection as for the score", () => {
    expect(weightedMean(unequal, (r) => r.pred)).toBe(weightedMean(unequal));
  });

  it("is the plain mean when the papers are the same size", () => {
    expect(weightedMean([
      { score: 60, outOf: 100 },
      { score: 80, outOf: 100 },
    ])).toBe(70);
  });

  it("falls back to a plain mean when a subject has no marks behind it", () => {
    // Rather than dropping that subject, which would leave a real score out.
    expect(weightedMean([{ score: 50, outOf: 100 }, { score: 100, outOf: null }])).toBe(75);
  });

  it("treats a paper recorded as out of nothing as having no weight", () => {
    expect(weightedMean([{ score: 50, outOf: 0 }, { score: 100, outOf: 50 }])).toBe(75);
  });

  it("is zero for a child with no subjects", () => {
    expect(weightedMean([])).toBe(0);
  });

  it("is zero rather than NaN when a score is missing", () => {
    expect(weightedMean([{ score: null, outOf: 100 }])).toBe(0);
  });
});
