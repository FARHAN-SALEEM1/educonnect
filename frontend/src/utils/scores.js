/**
 * Combining a child's subjects into one figure, in the browser.
 *
 * The same rule the API applies in `utils/academics.js`: a school combines
 * subjects by marks, so Islamiat out of 50 is half the paper that Mathematics
 * out of 100 is. Averaging the percentages instead treats them as equals, and
 * the portals then disagree with the result card — a parent reading "Overall
 * 66.7%" beside "Projected 75%" takes it for improvement when it is only two
 * different arithmetics on the same two subjects.
 *
 * Kept here rather than inline so the projection, the trend and anything
 * added later cannot drift apart, and so it can be tested without a DOM.
 */

/**
 * The weighted mean of `pick(row)` over rows that have a weight.
 *
 * Falls back to the plain mean when any row lacks one, which matches the API
 * exactly: a score with no marks behind it has no size, and dropping those
 * subjects would quietly leave a real score out of a child's figure.
 *
 * Rounded to whole numbers because every caller displays it as one.
 */
export const weightedMean = (rows = [], pick = (r) => r.score) => {
  const values = rows.map((r) => Number(pick(r)));
  const usable = values.every((v) => Number.isFinite(v));
  if (!rows.length || !usable) return 0;

  const weights = rows.map((r) => Number(r.outOf));
  if (weights.every((w) => Number.isFinite(w) && w > 0)) {
    const outOf = weights.reduce((sum, w) => sum + w, 0);
    const pooled = values.reduce((sum, v, i) => sum + v * weights[i], 0);
    return Math.round(pooled / outOf);
  }

  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
};
