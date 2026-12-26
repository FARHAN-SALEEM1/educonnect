/**
 * The AI figures a parent reads, derived here the way the web portal derives
 * them.
 *
 * The API does not send a score. An `AiInsight` row carries a type, a message
 * and a severity, and the score is what those add up to — so every client has
 * to work it out, and they have to work it out identically. A parent who sees
 * 85 on the phone and 72 on the web is not reading one number about one child.
 * This mirrors `frontend/src/adapters/legacy.js`; change one and change both.
 * That used to be a sentence and nothing else. `frontend/tests/score-parity.test.js`
 * now runs both copies over the same inputs and fails if they disagree, and
 * `tests/insight.test.ts` pins what this copy does.
 */

export type Insight = {
  id?: string;
  type?: string;
  message?: string;
  severity?: number;
  generatedAt?: string;
  subject?: { name?: string; color?: string } | null;
};

export type SubjectRow = {
  name: string;
  color?: string;
  score?: number | null;
  previousScore?: number | null;
  /** The letter the school's own grading policy gives, not a platform default. */
  grade?: string | null;
  predicted?: number | null;
};

export const hasAnyMark = (subjects: SubjectRow[] = []) =>
  subjects.some((x) => x.score !== null && x.score !== undefined);

/**
 * Nothing to judge is not the same as nothing wrong.
 *
 * The score starts at 100 and is docked for each concern, so a child with no
 * marks at all has no concerns and would score 100 — telling a guardian their
 * unmarked child is "Excellent". Absence of evidence is reported as absence.
 */
export const aiScoreFrom = (insights: Insight[] = [], hasMarks = true): number | null => {
  if (!hasMarks) return null;
  const penalty = insights.reduce((sum, i) => {
    // A strength or a forecast is not a concern, so neither costs anything.
    if (i.type === "STRENGTH" || i.type === "PREDICTION") return sum;
    if ((i.severity ?? 1) >= 3) return sum + 10;
    if (i.severity === 2) return sum + 5;
    return sum;
  }, 0);
  return Math.max(0, Math.min(100, 100 - penalty));
};

export const aiScoreLabel = (score: number | null | undefined) =>
  score === null || score === undefined
    ? "No marks recorded yet"
    : score >= 90
      ? "Excellent"
      : score >= 75
        ? "On track"
        : score >= 60
          ? "Needs support"
          : "At risk";

/**
 * The mean of the engine's per-subject forecasts.
 *
 * Subjects it has not forecast are left out rather than counted at their
 * current mark, which would drag a projection towards today's figure and make
 * the engine look more confident than it is.
 */
export const projectedAverage = (subjects: SubjectRow[] = []): number | null => {
  const preds = subjects
    .map((s) => s.predicted)
    .filter((v): v is number => v !== null && v !== undefined);
  if (!preds.length) return null;
  return Math.round(preds.reduce((a, b) => a + b, 0) / preds.length);
};

/** 1 = information, 2 = worth a look, 3 = needs attention. */
export const severityLabel = (severity?: number) =>
  (severity ?? 1) >= 3 ? "NEEDS ATTENTION" : severity === 2 ? "WATCH" : "INFO";

/**
 * What makes one of a teacher's classes that class and not another.
 *
 * A subject is one row in the database however many sections take it, so
 * `subjectId` alone is not an identity: a teacher who has English with both
 * 6 A and 6 B gets the same id twice. Keyed on it, React warned about
 * duplicate keys; compared on it, the class pickers on Attendance and Grade
 * Entry lit up two chips at once, leaving the teacher no way to tell which
 * register they were about to mark.
 */
export const classKey = (c: {
  subjectId?: string | null;
  grade?: string | null;
  section?: string | null;
}) => `${c.grade ?? ""}|${c.section ?? ""}|${c.subjectId ?? ""}`;
