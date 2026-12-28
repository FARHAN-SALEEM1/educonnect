-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "marksObtained" DOUBLE PRECISION,
ADD COLUMN     "marksOutOf" DOUBLE PRECISION;

-- Fill the weight in for every enrolment that already has marks.
--
-- Without this the column is null everywhere on a machine that did not run
-- the one-off backfill, and `averageScore` falls back to the plain mean — so
-- the figures quietly go back to being the ones this change exists to fix,
-- with nothing on screen to say so. A silent return to the old answer is
-- worse than the old answer.
--
-- `> 0` leaves alone the enrolments carrying a score with no marks behind it:
-- they have no weight to be given, and inventing one would be a claim about
-- marks nobody recorded.
UPDATE "enrollments" e
SET "marksObtained" = m.obtained,
    "marksOutOf"    = m.total
FROM (
  SELECT "enrollmentId", SUM(obtained) AS obtained, SUM(total) AS total
  FROM "assessments"
  GROUP BY "enrollmentId"
) m
WHERE m."enrollmentId" = e.id
  AND m.total > 0;
