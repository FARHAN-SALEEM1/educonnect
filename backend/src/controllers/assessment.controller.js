import { prisma } from "../config/prisma.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok, paginate, pageMeta } from "../utils/response.js";
import { audit } from "../utils/audit.js";
import { recalcEnrollment } from "../services/grading.service.js";
import { resolveTerm } from "../services/term.service.js";
import { readSessionId } from "../services/session.service.js";
import { resolveSession, sessionFilter } from "../services/session.service.js";
import { findAccessibleSubject } from "../utils/access.js";
import { assessmentAverage } from "../utils/academics.js";
import { policyFor } from "../services/grading.service.js";
import { count } from "../utils/plural.js";
import { calendarDateIn, DEFAULT_TIMEZONE } from "../utils/dates.js";

/** Where-clause that keeps teachers to their own subjects. */
const scopeWhere = (req) => ({
  ...(req.instituteId && { enrollment: { student: { instituteId: req.instituteId } } }),
  ...(req.user.role === "TEACHER" && {
    enrollment: {
      ...(req.instituteId && { student: { instituteId: req.instituteId } }),
      subject: { teacherId: req.user.teacherId },
    },
  }),
  ...(req.user.role === "PARENT" && {
    enrollment: { student: { parentId: req.user.parentId } },
  }),
});

/** GET /api/assessments */
export const listAssessments = asyncHandler(async (req, res) => {
  const { page, limit, skip } = paginate(req.query);
  const { studentId, subjectId, type, term, from, to } = req.query;

  /**
   * A term is named by the school now, and named within one year — so it has
   * to be resolved against a session before it means anything. Nothing named
   * means every term, which is what this always did.
   */
  const session = await resolveSession(req.instituteId, req.query.session);
  const examTerm = term ? await resolveTerm(session.id, term) : null;

  const where = {
    ...scopeWhere(req),
    ...(type && { type }),
    ...(examTerm && { examTermId: examTerm.id }),
    ...((from || to) && {
      takenOn: {
        ...(from && { gte: new Date(from) }),
        ...(to && { lte: new Date(to) }),
      },
    }),
  };

  if (studentId || subjectId) {
    where.enrollment = {
      ...(where.enrollment || {}),
      ...(studentId && { studentId }),
      ...(subjectId && { subjectId }),
    };
  }

  const [total, assessments] = await Promise.all([
    prisma.assessment.count({ where }),
    prisma.assessment.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ takenOn: "desc" }, { id: "asc" }],
      include: {
        examTerm: { select: { name: true } },
        enrollment: {
          include: {
            student: { select: { id: true, name: true, rollNo: true, grade: true, section: true } },
            subject: { select: { id: true, name: true, color: true } },
          },
        },
      },
    }),
  ]);

  const data = assessments.map((a) => ({
    id: a.id,
    title: a.title,
    type: a.type,
    // The school's own name for the term, not an enum value.
    term: a.examTerm?.name ?? null,
    examTermId: a.examTermId,
    obtained: a.obtained,
    total: a.total,
    percentage: Number(((a.obtained / a.total) * 100).toFixed(1)),
    takenOn: a.takenOn,
    remarks: a.remarks,
    student: a.enrollment.student,
    subject: a.enrollment.subject,
  }));

  return ok(res, data, "Assessments fetched", pageMeta(total, page, limit));
});


/**
 * Whether a mark being entered is the paper already on file, or a new one.
 *
 * Entering the same paper again used to add a second row and say nothing. A
 * teacher who typed 88, saw it should have been 92 and entered it again did
 * not correct the mark — the child had both, and the reported average was 90.
 * Two taps on a slow line gave three. That average is what the result card
 * prints, what the class rank is built from and what the at-risk flag reads,
 * so the only failure mode here is the silent one.
 *
 * The same paper is the same child, subject, term, title, kind **and day**.
 * The day matters and is not padding: `tests/gradebookcolumns.test.js` exists
 * because teachers reuse titles, and a "quiz" in August and a "quiz" in
 * October are two different sittings that must both appear. Matching on the
 * title alone merged them. Matching on the calendar day keeps them apart
 * while still treating two entries made minutes apart as the one paper, which
 * is the case this is here for — `takenOn` defaults to the moment of the
 * request, so the instants differ even when the day does not.
 *
 * A correction made on a later day therefore lands as a second row. That is
 * the honest outcome: on a different day the product cannot tell a correction
 * from a second sitting, and a visible extra row can be deleted, where a
 * silently averaged one cannot be noticed.
 */
const samePaperAmong = (candidates, takenOn, timeZone) => {
  const day = calendarDateIn(timeZone, takenOn ? new Date(takenOn) : new Date());
  return candidates.find((a) => calendarDateIn(timeZone, new Date(a.takenOn)) === day) ?? null;
};

/** POST /api/assessments — record one mark. */
export const createAssessment = asyncHandler(async (req, res) => {
  // `session` names the year to file the mark under; it is not a column on the
  // mark itself, so it must not ride along into the create below.
  const { studentId, subjectId, session: _session, term: _term, ...data } = req.body;

  await findAccessibleSubject(req, subjectId);

  /**
   * The enrolment for the year the mark belongs to.
   *
   * This used to read `studentId_subjectId` — the composite unique — which can
   * name only one enrolment per subject for a student's whole time at the
   * school. A student repeating a year, or a school reusing a subject across
   * years, has more than one, and the unique is due to gain the session for
   * exactly that reason. Asking by session says which year the mark is for.
   */
  const session = await resolveSession(req.instituteId, req.body.session);
  /**
   * The term the school itself named, resolved inside the year the mark is
   * being filed under. Nothing named files the mark under no term, which is
   * right for a class test that belongs to no formal examination.
   */
  const examTerm = await resolveTerm(session.id, req.body.term);

  const enrollment = await prisma.enrollment.findFirst({
    where: { studentId, subjectId, ...sessionFilter(session?.id) },
    // The school's own timezone decides which calendar day a mark was entered
    // on, which is part of telling one sitting from another.
    include: { student: { select: { institute: { select: { timezone: true } } } } },
  });
  if (!enrollment) {
    throw ApiError.badRequest(
      session
        ? `This student is not enrolled in that subject for ${session.name}`
        : "This student is not enrolled in that subject"
    );
  }

  /**
   * Entering the same paper again corrects it rather than adding a second.
   *
   * This used to create a row every time, and nothing anywhere said so. A
   * teacher who typed 88, saw it was meant to be 92 and entered it again did
   * not correct the mark — the child then had both, and the reported average
   * was 90. Tapping save twice on a slow line gave three. The average is the
   * number the result card prints, the class rank is built from, and the
   * at-risk flag reads, so the one failure mode here is the silent one.
   *
   * The same paper means the same child, the same subject, the same term, the
   * same title and the same kind of assessment. Two quizzes a teacher both
   * called "Quiz" are still two if they are of different kinds, and a school
   * that genuinely wants a second with the same name gives it its own title —
   * which is also the only way either of them can be told apart on a card.
   *
   * `takenOn` is deliberately not part of that identity. It defaults to the
   * moment of the request, so two taps a second apart carry different values
   * and matching on it would have missed the case this is here for.
   */
  const title = typeof data.title === "string" ? data.title.trim() : data.title;
  const timeZone = enrollment.student?.institute?.timezone || DEFAULT_TIMEZONE;

  /**
   * Looking and writing have to be one step, or they are not a correction.
   *
   * Checking for the mark and then writing it is two statements, and six
   * requests arriving together all looked before any of them had written —
   * which produced two rows instead of one. There is no unique index that
   * expresses this: the term is nullable, and in PostgreSQL two NULLs are
   * distinct, so a mark belonging to no formal term would never collide; the
   * title is matched case-insensitively, which a plain unique cannot do.
   *
   * So the enrolment row is locked for the length of the write. That is the
   * narrowest lock that works — every mark for one child in one subject
   * queues, and every other child's marks carry on in parallel, which is what
   * a class of forty being entered at once actually needs.
   */
  const assessment = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM enrollments WHERE id = ${enrollment.id} FOR UPDATE`;

    const candidates = await tx.assessment.findMany({
      where: {
        enrollmentId: enrollment.id,
        examTermId: examTerm?.id ?? null,
        title: { equals: title, mode: "insensitive" },
        ...(data.type ? { type: data.type } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
    const existing = samePaperAmong(candidates, data.takenOn, timeZone);

    return existing
      ? {
          row: await tx.assessment.update({ where: { id: existing.id }, data: { ...data, title } }),
          replaced: true,
          /**
           * What the mark was before this replaced it.
           *
           * Recording a correction as "assessment.update" and nothing else
           * was enough while a correction left the old mark standing as a
           * second row — wrong in the figures, but at least still on screen.
           * It now overwrites, which is right, and that makes this the only
           * surviving record of the earlier number.
           *
           * A parent at the counter saying "it said 85 last week" is the
           * ordinary case this exists for, and a school that can only answer
           * "someone changed it" has lost the argument.
           */
          was: { obtained: existing.obtained, total: existing.total },
        }
      : {
          row: await tx.assessment.create({
            data: { ...data, title, enrollmentId: enrollment.id, examTermId: examTerm?.id ?? null },
          }),
          replaced: false,
          was: null,
        };
  });
  const existing = assessment.replaced;

  // Roll the new mark into the student's subject score.
  await recalcEnrollment(enrollment.id);

  const row = assessment.row;
  audit(req, {
    action: existing ? "assessment.update" : "assessment.create",
    entity: "Assessment",
    entityId: row.id,
    // Both ends of a correction, so the change can be answered for later.
    meta: assessment.was
      ? { from: assessment.was, to: { obtained: row.obtained, total: row.total }, title: row.title }
      : null,
  });
  // Said plainly, because a teacher who meant to add a second needs to know
  // this replaced one instead — "recorded" twice over is how the duplicates
  // went unnoticed in the first place.
  return created(
    res,
    row,
    existing
      ? `${row.title} updated to ${row.obtained}/${row.total} — it was already recorded for this term, so this replaced it`
      : "Assessment recorded"
  );
});

/**
 * POST /api/assessments/bulk
 * Enter one assessment for a whole class in a single request — the flow
 * behind the teacher portal's "+ Add Assessment" button.
 */
export const bulkCreateAssessments = asyncHandler(async (req, res) => {
  const { subjectId, title, type, term, total, takenOn, results } = req.body;

  await findAccessibleSubject(req, subjectId);

  const session = await resolveSession(req.instituteId, req.body.session);
  const examTerm = await resolveTerm(session.id, term);
  const studentIds = results.map((r) => r.studentId);
  const enrollments = await prisma.enrollment.findMany({
    where: { subjectId, studentId: { in: studentIds }, ...sessionFilter(session?.id) },
    select: { id: true, studentId: true },
  });

  const enrollmentByStudent = new Map(enrollments.map((e) => [e.studentId, e.id]));

  // One read for the school's own timezone, which decides the calendar day a
  // sitting belongs to. See samePaperAmong.
  const school = await prisma.institute.findUnique({
    where: { id: req.instituteId },
    select: { timezone: true },
  });
  const timeZone = school?.timezone || DEFAULT_TIMEZONE;

  const skipped = [];
  const rows = [];

  for (const r of results) {
    const enrollmentId = enrollmentByStudent.get(r.studentId);
    if (!enrollmentId) {
      skipped.push({ studentId: r.studentId, reason: "not enrolled in this subject" });
      continue;
    }
    if (r.obtained > total) {
      skipped.push({ studentId: r.studentId, reason: `obtained (${r.obtained}) exceeds total (${total})` });
      continue;
    }
    rows.push({
      enrollmentId,
      title,
      type,
      examTermId: examTerm?.id ?? null,
      total,
      obtained: r.obtained,
      remarks: r.remarks ?? null,
      ...(takenOn && { takenOn }),
    });
  }

  if (!rows.length) {
    throw ApiError.badRequest("No valid results to record", skipped);
  }

  /**
   * A class entered twice is a class corrected, not a class counted twice.
   *
   * `createMany` added a second row for every child, so a teacher interrupted
   * halfway and starting the sheet again doubled the whole register — and the
   * average each of those children is ranked on. This takes the same view as
   * the single-mark path above: the same subject, term, title and kind is the
   * same paper, so it is updated.
   */
  const cleanTitle = typeof title === "string" ? title.trim() : title;
  // Sorted, so two sheets for overlapping classes take their locks in the
  // same order and cannot wait on each other for ever.
  const lockIds = [...new Set(rows.map((r) => r.enrollmentId))].sort();

  const { fresh, corrected, changes } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM enrollments WHERE id = ANY(${lockIds}) ORDER BY id FOR UPDATE`;

    const already = await tx.assessment.findMany({
      where: {
        enrollmentId: { in: lockIds },
        examTermId: examTerm?.id ?? null,
        title: { equals: cleanTitle, mode: "insensitive" },
        ...(type ? { type } : {}),
      },
      // obtained and total so a correction can say what it replaced; the
      // bulk sheet overwrites, and this is the only record of the earlier
      // number once it has.
      select: { id: true, enrollmentId: true, takenOn: true, obtained: true, total: true },
    });
    // Grouped per child first, so the day comparison picks that child's own
    // sitting rather than whichever row happened to come back first.
    const byEnrollment = new Map();
    for (const id of lockIds) {
      const mine = already.filter((a) => a.enrollmentId === id);
      const same = samePaperAmong(mine, takenOn, timeZone);
      if (same) byEnrollment.set(id, same);
    }

    const toCreate = rows.filter((r) => !byEnrollment.has(r.enrollmentId));
    const toUpdate = rows.filter((r) => byEnrollment.has(r.enrollmentId));

    if (toCreate.length) {
      await tx.assessment.createMany({ data: toCreate.map((r) => ({ ...r, title: cleanTitle })) });
    }
    for (const row of toUpdate) {
      await tx.assessment.update({
        where: { id: byEnrollment.get(row.enrollmentId).id },
        data: { total: row.total, obtained: row.obtained, remarks: row.remarks, ...(row.takenOn && { takenOn: row.takenOn }) },
      });
    }
    return {
      fresh: toCreate,
      corrected: toUpdate,
      /** Both ends of every mark this sheet wrote over. */
      changes: toUpdate.map((row) => {
        const before = byEnrollment.get(row.enrollmentId);
        return {
          enrollmentId: row.enrollmentId,
          from: { obtained: before.obtained, total: before.total },
          to: { obtained: row.obtained, total: row.total },
        };
      }),
    };
  });

  // Outside the transaction: a recalculation reads a good deal and holding
  // forty enrolment locks while it runs would make one sheet block the next.
  for (const row of rows) await recalcEnrollment(row.enrollmentId);

  audit(req, {
    action: "assessment.bulk_create",
    entity: "Assessment",
    meta: {
      subjectId,
      title,
      recorded: fresh.length,
      updated: corrected.length,
      skipped: skipped.length,
      // What each replaced mark used to be. Counts alone cannot answer a
      // parent asking why their child's number changed, and a sheet entered
      // twice replaces every mark on it at once.
      replaced: changes.length ? changes : undefined,
    },
  });

  /**
   * Said three ways, because a sheet entered twice is the ordinary case and
   * "recorded for 0 students, and updated for 10 others" is not a sentence.
   */
  const said = !corrected.length
    ? `${cleanTitle} recorded for ${count(fresh.length,"student")}`
    : !fresh.length
      ? `${cleanTitle} updated for ${count(corrected.length,"student")} — they already had it this term, so this replaced it`
      : `${cleanTitle} recorded for ${count(fresh.length,"student")}, and updated for ${count(corrected.length,"other")} who already had it this term`;

  return created(res, { recorded: fresh.length, updated: corrected.length, skipped }, said);
});

/** PATCH /api/assessments/:id */
export const updateAssessment = asyncHandler(async (req, res) => {
  const existing = await prisma.assessment.findFirst({
    where: { id: req.params.id, ...scopeWhere(req) },
  });
  if (!existing) throw ApiError.notFound("Assessment not found");

  const obtained = req.body.obtained ?? existing.obtained;
  const total = req.body.total ?? existing.total;
  if (obtained > total) throw ApiError.badRequest("Obtained marks cannot exceed total marks");

  const assessment = await prisma.assessment.update({
    where: { id: existing.id },
    data: req.body,
  });

  await recalcEnrollment(existing.enrollmentId);

  // A changed mark is the thing a school is most often challenged about, and
  // the row keeps no history of its own — the update overwrites the figure and
  // the enrollment average is recomputed from the new one. Without this entry
  // there is nothing left to say the mark was ever different, or who changed
  // it.
  audit(req, {
    action: "assessment.update",
    entity: "Assessment",
    entityId: assessment.id,
    meta: {
      enrollmentId: existing.enrollmentId,
      title: assessment.title,
      from: { obtained: existing.obtained, total: existing.total },
      to: { obtained: assessment.obtained, total: assessment.total },
    },
  });

  return ok(res, assessment, "Assessment updated");
});

/** DELETE /api/assessments/:id */
export const deleteAssessment = asyncHandler(async (req, res) => {
  const existing = await prisma.assessment.findFirst({
    where: { id: req.params.id, ...scopeWhere(req) },
  });
  if (!existing) throw ApiError.notFound("Assessment not found");

  await prisma.assessment.delete({ where: { id: existing.id } });
  await recalcEnrollment(existing.enrollmentId);

  // Deleting a mark moves the student's average, so a guardian can notice the
  // change without ever being told a mark was removed. This is the record of
  // what went and who took it.
  audit(req, {
    action: "assessment.delete",
    entity: "Assessment",
    entityId: existing.id,
    meta: {
      enrollmentId: existing.enrollmentId,
      title: existing.title,
      obtained: existing.obtained,
      total: existing.total,
    },
  });

  return ok(res, null, "Assessment deleted");
});

/**
 * GET /api/assessments/gradebook?subjectId=&grade=&section=
 * The teacher portal's grade book grid: one row per student, one column
 * per assessment title, plus the running average and letter grade.
 */
export const gradebook = asyncHandler(async (req, res) => {
  const { subjectId, grade, section, term } = req.query;
  if (!subjectId) throw ApiError.badRequest("subjectId is required");

  const subject = await findAccessibleSubject(req, subjectId);
  /**
   * The school's own scale, not the platform's.
   *
   * Bands and the pass mark are set per school, but only the result card ever
   * asked — so a school that moved A+ to 80 saw it on the card and nowhere
   * else. Reading the live policy here also means a scale change shows up at
   * once, instead of waiting for every subject to be recalculated.
   */
  const grading = await policyFor(subject.instituteId);
  // The year being marked. A gradebook mixing two years would list a student
  // twice and average across both.
  const session = await resolveSession(req.instituteId, req.query.session);
  const examTerm = term ? await resolveTerm(session.id, term) : null;

  const enrollments = await prisma.enrollment.findMany({
    where: {
      subjectId,
      ...sessionFilter(session?.id),
      student: {
        ...(grade && { grade }),
        ...(section && { section }),
        status: "ACTIVE",
      },
    },
    include: {
      student: { select: { id: true, name: true, rollNo: true, grade: true, section: true } },
      // `?term=` narrows the book to one term's marks. Without it the book
      // shows the whole year, which is what it always did.
      assessments: {
        ...(examTerm && { where: { examTermId: examTerm.id } }),
        include: { examTerm: { select: { name: true } } },
        orderBy: { takenOn: "asc" },
      },
    },
  });

  /**
   * One column per sitting, not per title.
   *
   * The columns used to be the distinct titles, and each cell was filled with
   * `assessments.find(a => a.title === title)` — the first match. A teacher who
   * sets a quiz called "quiz" twice therefore got one column and one of the two
   * marks; the other was invisible in the book and in the CSV, while still
   * counting towards the average printed beside it. The page showed 12/20 and
   * 18/20 next to an average of 82%, which is the arithmetic of a third mark
   * nobody could see.
   *
   * `bulkCreateAssessments` writes one row per enrolment sharing a title, type,
   * total, term and date, so that tuple is most of what a column is. It is not
   * quite all of it: the two quizzes above were recorded forty-four seconds
   * apart on the same afternoon, so they agree on every one of those fields.
   * A batch has no id of its own to key on, so where a group holds more than
   * one paper for a student it opens that many columns, and each student's
   * marks fill them in the order they were entered.
   */
  const groupOf = (a) =>
    [
      a.title,
      a.type,
      a.total,
      a.examTermId ?? "",
      a.takenOn ? a.takenOn.toISOString().slice(0, 10) : "",
    ].join("|");

  /** Each enrolment's marks, bucketed by group and kept in entry order. */
  const bucketed = new Map();
  for (const e of enrollments) {
    const byGroup = new Map();
    for (const a of [...e.assessments].sort((x, y) => x.createdAt - y.createdAt)) {
      const g = groupOf(a);
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(a);
    }
    bucketed.set(e.id, byGroup);
  }

  /** How many columns each group needs — the most any one student sat. */
  const groups = new Map();
  for (const byGroup of bucketed.values()) {
    for (const [g, list] of byGroup) {
      const seen = groups.get(g);
      if (!seen) groups.set(g, { slots: list.length, sample: list[0] });
      else seen.slots = Math.max(seen.slots, list.length);
    }
  }

  const titleCounts = new Map();
  for (const { sample } of groups.values())
    titleCounts.set(sample.title, (titleCounts.get(sample.title) ?? 0) + 1);

  const columns = [...groups.entries()]
    .sort(([, a], [, b]) => {
      const t = (a.sample.takenOn?.getTime() ?? 0) - (b.sample.takenOn?.getTime() ?? 0);
      return t !== 0 ? t : a.sample.title.localeCompare(b.sample.title);
    })
    .flatMap(([g, { slots, sample }]) =>
      Array.from({ length: slots }, (_, i) => {
        /*
         * The date appears only when the title alone would not tell two
         * columns apart, and the number only when one sitting was not enough,
         * so a book with no repeats keeps its clean headings.
         *
         * Read back in UTC, because `takenOn` is a date rather than a moment:
         * it is stored at midnight UTC, and formatting that in a server zone
         * behind UTC names the day before. A paper sat on the 31st was labelled
         * "30 Aug" — the same mistake the absence mail already carries a comment
         * about, where a register saved for Wednesday told a guardian their
         * child was absent on Tuesday.
         */
        const dated =
          titleCounts.get(sample.title) > 1 && sample.takenOn
            ? `${sample.title} · ${sample.takenOn.toLocaleDateString("en-GB", {
                timeZone: "UTC",
                day: "numeric",
                month: "short",
              })}`
            : sample.title;
        return {
          key: `${g}#${i}`,
          title: sample.title,
          type: sample.type,
          takenOn: sample.takenOn,
          term: sample.examTerm?.name ?? null,
          label: slots > 1 ? `${dated} (${i + 1})` : dated,
        };
      })
    );

  const rows = enrollments
    .map((e) => {
      const marks = {};
      const byGroup = bucketed.get(e.id) ?? new Map();
      for (const col of columns) {
        const hash = col.key.lastIndexOf("#");
        const a = (byGroup.get(col.key.slice(0, hash)) ?? [])[Number(col.key.slice(hash + 1))];
        marks[col.key] = a
          ? { obtained: a.obtained, total: a.total, term: a.examTerm?.name ?? null, percentage: Number(((a.obtained / a.total) * 100).toFixed(1)) }
          : null;
      }
      // Asked for one term, the average is that term's. Leaving it as the
      // rolled-up `currentScore` would show one term's marks beside the whole
      // year's average, which is two periods on one screen.
      const average = term ? assessmentAverage(e.assessments) : e.currentScore;

      return {
        enrollmentId: e.id,
        student: e.student,
        marks,
        average,
        // The average the marks in this book add up to. Differs from
        // `average` only when somebody typed a score by hand.
        marksAverage: assessmentAverage(e.assessments),
        previousScore: e.previousScore,
        letterGrade: grading.letterGrade(average),
        // A term average has nothing to trend against — `previousScore` is
        // last term's roll-up, not the term before this one.
        trend:
          !term && e.currentScore !== null && e.previousScore !== null
            ? Number((e.currentScore - e.previousScore).toFixed(1))
            : 0,
      };
    })
    .sort((a, b) => a.student.name.localeCompare(b.student.name));

  return ok(res, {
    subject: { id: subject.id, name: subject.name, color: subject.color, grade: subject.grade },
    columns,
    rows,
    classAverage: rows.length
      ? Number(
          (
            rows.reduce((s, r) => s + (r.average ?? 0), 0) /
            rows.filter((r) => r.average !== null).length || 0
          ).toFixed(1)
        )
      : 0,
  });
});
