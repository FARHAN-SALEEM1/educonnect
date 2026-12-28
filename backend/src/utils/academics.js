/**
 * Shared academic maths: percentage → letter grade → grade point,
 * attendance rates, and the next-term score prediction.
 * Keeping it in one place means the teacher portal, parent portal and
 * report exports can never disagree about a student's grade.
 */
import { gradingFor } from "./grading.js";

/**
 * The platform's own scale, for callers with no school in hand.
 *
 * There used to be a second band table here, and it was the one nearly the
 * whole product actually used — the student list, both dashboards, the
 * gradebook and the stored letter on an enrolment all read it, while only the
 * result card read the school's own. A school that set A+ at 80 therefore saw
 * A+ on the card and A− everywhere else in the app.
 *
 * There is one band table now, in utils/grading.js, and these three are the
 * unconfigured fallback rather than a rival opinion. Anything that knows which
 * school it is answering about should use gradingFor(institute) or
 * policyFor(instituteId) instead of these.
 */
const platform = gradingFor(null);

export const letterGrade = (score) => platform.letterGrade(score);
export const gradePoint = (score) => platform.gradePoint(score);


/**
 * One child's overall figure across their subjects.
 *
 * Combined by marks, not by averaging the percentages — because a school
 * combines subjects by marks. Islamiat out of 50 is half the paper that
 * Mathematics out of 100 is, and a child on 50/100 and 50/50 has 100 out of
 * 150, which is 66.7%. Averaging 50% and 100% says 75%.
 *
 * Both numbers used to appear on the same result card: 75% in the "Overall
 * Average" box a parent reads first, and `100 / 150 = 66.7%` in the Total row
 * below it. The grade beside that row came from the 75%, so the card could
 * print 66.7% and award an A for it while its own scale called 66.7% a B. The
 * class position was ordered on it too, which is the number a Pakistani school
 * is least willing to be wrong about.
 *
 * `marksOutOf` is the weight, stored on the enrolment by `recalcEnrollment`
 * from the same assessments that produced `currentScore`. Weighting a
 * percentage by the marks it was scored out of returns exactly the pooled
 * figure — `Σ(score × outOf) / Σ(outOf)` is `100 × Σobtained / Σ(outOf)` —
 * so this agrees with the grand total by construction rather than by anyone
 * remembering to keep the two in step.
 *
 * It falls back to the plain mean when any scored subject has no weight. That
 * should not arise for marks entered through the product — `recalcEnrollment`
 * clears the score when there are no assessments, so a score implies marks —
 * but rows predating this, and a paper recorded as out of nothing, have no
 * size to be weighted by. Dropping those subjects would quietly leave a real
 * score off a child's card, which is worse than an unweighted mean.
 */
/**
 * How a class is doing in one subject: every child counts once.
 *
 * `averageScore` answers a different question — how one child is doing across
 * their subjects — and weighs by marks to answer it, because a paper out of 50
 * is half of one out of 100. Point it at a subject's enrolments and that
 * weighting turns into something nobody means: a child who sat three papers
 * gets more say in the class average than one who sat two, so a class looks
 * better or worse depending on who missed a test.
 *
 * Two readings of one list, and the only thing telling them apart was which
 * fields the query happened to select. `include` on a relation returns every
 * column, so the teacher dashboard started weighting its class averages by
 * attendance at exams the moment the weight existed — silently, and with no
 * test to notice.
 *
 * So the two questions have two functions. This one is the plain mean, and it
 * stays the plain mean whatever the rows carry.
 */
export const classAverage = (enrollments = []) => {
  const scored = enrollments.filter((e) => e.currentScore !== null && e.currentScore !== undefined);
  if (!scored.length) return 0;
  return Number((scored.reduce((sum, e) => sum + e.currentScore, 0) / scored.length).toFixed(1));
};

export const averageScore = (enrollments = []) => {
  const scored = enrollments.filter((e) => e.currentScore !== null && e.currentScore !== undefined);
  if (!scored.length) return 0;

  const weights = scored.map((e) => Number(e.marksOutOf));
  if (weights.every((w) => Number.isFinite(w) && w > 0)) {
    const outOf = weights.reduce((sum, w) => sum + w, 0);
    const pooled = scored.reduce((sum, e, i) => sum + e.currentScore * weights[i], 0);
    return Number((pooled / outOf).toFixed(1));
  }

  return Number((scored.reduce((s, e) => s + e.currentScore, 0) / scored.length).toFixed(1));
};

/**
 * Next-term prediction: current score plus the term-over-term trend,
 * damped to 60% so one good term doesn't over-promise, then clamped 0-100.
 */
export const predictScore = (current, previous) => {
  if (current === null || current === undefined) return null;
  if (previous === null || previous === undefined) return Math.round(current);
  const trend = (current - previous) * 0.6;
  return Math.max(0, Math.min(100, Math.round(current + trend)));
};

/** Percentage of a subject's assessments, used to derive the current score. */
/**
 * The marks themselves: what was obtained, out of what.
 *
 * A Pakistani result card is written in marks — "82 / 100" per subject and
 * "850 / 1100" at the foot — with the percentage as a summary of them, not a
 * replacement for them. This was computed inside `assessmentAverage` and thrown
 * away, so the card could only ever show the percentage and a parent had no way
 * to check the arithmetic.
 */
export const marksTotal = (assessments = []) =>
  assessments.reduce(
    (acc, a) => ({ obtained: acc.obtained + a.obtained, total: acc.total + a.total }),
    { obtained: 0, total: 0 }
  );

export const assessmentAverage = (assessments = []) => {
  if (!assessments.length) return null;
  const totals = marksTotal(assessments);
  if (!totals.total) return null;
  return Number(((totals.obtained / totals.total) * 100).toFixed(1));
};

/**
 * The counts + rate the dashboards show, from statuses already tallied.
 *
 * Kept separate from `attendanceSummary` so the database can do the counting.
 * Reading every row to tally it in JavaScript is fine for one child and not
 * for a school: at 1,200 students and a term of registers the summary endpoint
 * was pulling 72,000 rows into memory and taking ten seconds. The rule for what
 * counts as attendance lives here, once, whichever way the counting happened.
 */
export const summaryFromCounts = (counts = {}) => {
  const present = counts.PRESENT ?? 0;
  const absent = counts.ABSENT ?? 0;
  const late = counts.LATE ?? 0;
  const leave = counts.LEAVE ?? 0;
  const total = present + absent + late + leave;
  // A late arrival still counts as attendance for the headline rate.
  const attended = present + late;
  return {
    present,
    absent,
    late,
    leave,
    total,
    rate: total ? Number(((attended / total) * 100).toFixed(1)) : 0,
  };
};

/** Turns raw attendance rows into the counts + rate the dashboards show. */
export const attendanceSummary = (records = []) => {
  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, LEAVE: 0 };
  for (const r of records) counts[r.status] = (counts[r.status] || 0) + 1;
  return summaryFromCounts(counts);
};

/** Ranks a student within their class by average score. Returns { rank, classSize }. */
export const classRank = (studentAverages, studentId) => {
  const sorted = [...studentAverages].sort((a, b) => b.average - a.average);
  const index = sorted.findIndex((s) => s.studentId === studentId);
  return {
    rank: index === -1 ? null : index + 1,
    classSize: sorted.length,
  };
};

/** "2026-03" for a given date — the period key used by fee invoices. */
export const periodKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** "2026-03" → "Mar 2026" */
export const periodLabel = (period) => {
  const [year, month] = period.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[month - 1]} ${year}`;
};
