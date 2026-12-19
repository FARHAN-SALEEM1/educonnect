import { prisma } from "../config/prisma.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import { audit } from "../utils/audit.js";
import { count as plural } from "../utils/plural.js";
import { assertBranchInInstitute } from "../utils/access.js";

/**
 * Academic classes — the school's own class/section structure.
 *
 * A class here is metadata: what the school calls it, its code, year, room and
 * class teacher. It is deliberately not the owner of student membership; see
 * the comment on the model. A class's roster is every student whose
 * `grade`/`section` match the class's `name`/`section`, which is the pair
 * attendance, the gradebook and the parent timetable already read.
 */

const CLASS_INCLUDE = {
  classTeacher: { select: { id: true, name: true, code: true } },
  branch: { select: { id: true, name: true, code: true } },
};

/**
 * Two classes are the same class when their names read the same, not when
 * their bytes match.
 *
 * Postgres compares strings case-sensitively, so "Grade 9"/"A" and
 * "grade 9"/"a" both slipped past the clash checks below and a school ended
 * up with two classes for one room of children. A class owns no student
 * rows: its roster is everyone whose grade and section match this very pair,
 * and the register, the gradebook and the parent timetable all read it. So a
 * duplicate does not merely clutter the Classes screen — it splits all three
 * in two, and neither half holds the whole class.
 *
 * Inner spacing is folded for the same reason: "Grade  9" is not a new class.
 */
const fold = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The class in `year` that `candidate` would collide with, or null. A code
 * clash is reported ahead of a name clash, as it always was. `skipId` is the
 * row being edited, which cannot clash with itself.
 */
const findClash = async (instituteId, year, candidate, skipId = null) => {
  const siblings = await prisma.academicClass.findMany({
    where: { instituteId, academicYear: year, ...(skipId && { id: { not: skipId } }) },
    select: { id: true, name: true, section: true, code: true, branchId: true },
  });
  const onCode = siblings.find((c) => fold(c.code) === fold(candidate.code));
  if (onCode) return { row: onCode, on: "code" };
  // A grade and section identify one class *at one campus*, so the pair only
  // clashes within the same campus — Gulberg and DHA may each run a Grade 8 A.
  const onPair = siblings.find(
    (c) =>
      fold(c.name) === fold(candidate.name) &&
      fold(c.section) === fold(candidate.section) &&
      (c.branchId ?? null) === (candidate.branchId ?? null)
  );
  return onPair ? { row: onPair, on: "pair" } : null;
};

/**
 * The year a roster is live for.
 *
 * A student carries one grade and one section, with no year attached — so a
 * class row only describes where somebody sits *now* if the class belongs to
 * the year the school is actually running. A school that had set up next
 * year's "Grade 3 A" while this year's still had children in it saw the same
 * child counted in both, and neither number was wrong on its own.
 *
 * A school with no current session yet (one that has only just signed up)
 * falls back to counting, because the alternative is a Classes screen that
 * reports nothing at all.
 */
const liveYearFor = async (instituteId) => {
  const session = await prisma.academicSession.findFirst({
    where: { instituteId, isCurrent: true },
    select: { name: true },
  });
  return session?.name ?? null;
};

/**
 * Which class row owns each grade/section pair right now.
 *
 * A student carries one grade and one section with no year attached, so when
 * two class rows share that pair — this year's "Grade 3 A" and next year's —
 * both counted the same child and neither number was wrong on its own.
 * Exactly one of them has to claim the roster.
 *
 * The one the school is running wins. Where there is none — a year has been
 * promoted into "Grade 10 A" for 2027-28 before the session rolled over, so
 * the children already carry it and no current-year class has that pair — the
 * latest year wins, because students only ever move forward.
 *
 * A school with no current session yet falls back to the latest year too.
 */
const ownersOf = async (instituteId, liveYear) => {
  if (!instituteId) return null;

  const all = await prisma.academicClass.findMany({
    where: { instituteId },
    select: { id: true, name: true, section: true, academicYear: true, branchId: true },
  });

  const best = new Map();
  for (const c of all) {
    const key = `${c.name}|${c.section}|${c.branchId ?? ""}`;
    const held = best.get(key);
    if (!held) {
      best.set(key, c);
      continue;
    }
    const heldIsLive = held.academicYear === liveYear;
    const cIsLive = c.academicYear === liveYear;
    if (cIsLive && !heldIsLive) best.set(key, c);
    else if (cIsLive === heldIsLive && c.academicYear > held.academicYear) best.set(key, c);
  }

  return new Set([...best.values()].map((c) => c.id));
};

/** The roster and teaching load behind a class, counted from live data. */
const withCounts = async (cls, owners) => {
  const owns = !owners || owners.has(cls.id);

  // A campus class holds only that campus's children; a class with no
  // campus holds everyone in the grade, which is what a single-site
  // school has always had.
  const rosterWhere = {
    instituteId: cls.instituteId,
    grade: cls.name,
    section: cls.section,
    ...(cls.branchId && { branchId: cls.branchId }),
  };

  const [students, subjects, slots] = await Promise.all([
    owns ? prisma.student.count({ where: rosterWhere }) : 0,
    prisma.subject.count({
      where: { instituteId: cls.instituteId, OR: [{ grade: cls.name }, { grade: null }] },
    }),
    prisma.timetableSlot.count({
      where: { instituteId: cls.instituteId, grade: cls.name, section: cls.section },
    }),
  ]);
  return {
    ...cls,
    studentCount: students,
    subjectCount: subjects,
    slotCount: slots,
    // So a screen can say which row the children are actually counted under.
    holdsTheRoster: owns,
  };
};

/** Both of the above, for the callers that handle one class. */
const countsFor = async (cls) =>
  withCounts(cls, await ownersOf(cls.instituteId, await liveYearFor(cls.instituteId)));

/** GET /api/classes */
export const listClasses = asyncHandler(async (req, res) => {
  const { search, academicYear, includeArchived } = req.query;

  const classes = await prisma.academicClass.findMany({
    where: {
      ...(req.instituteId && { instituteId: req.instituteId }),
      ...(academicYear && { academicYear }),
      // Archived classes are hidden unless asked for — an archived class is
      // still referenced by last year's timetable and must not vanish.
      ...(includeArchived === "true" ? {} : { isArchived: false }),
      ...(search && {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { section: { contains: search, mode: "insensitive" } },
          { code: { contains: search, mode: "insensitive" } },
          { room: { contains: search, mode: "insensitive" } },
        ],
      }),
    },
    include: CLASS_INCLUDE,
    orderBy: [{ academicYear: "desc" }, { name: "asc" }, { section: "asc" }],
  });

  const owners = await ownersOf(req.instituteId, await liveYearFor(req.instituteId));
  const data = await Promise.all(classes.map((c) => withCounts(c, owners)));

  // Every year present, so the filter can be built without a second call.
  const years = await prisma.academicClass.findMany({
    where: { ...(req.instituteId && { instituteId: req.instituteId }) },
    distinct: ["academicYear"],
    select: { academicYear: true },
    orderBy: { academicYear: "desc" },
  });

  return ok(res, data, "Classes fetched", { academicYears: years.map((y) => y.academicYear) });
});

/** GET /api/classes/:id — the class plus its roster. */
export const getClass = asyncHandler(async (req, res) => {
  const cls = await prisma.academicClass.findFirst({
    where: { id: req.params.id, ...(req.instituteId && { instituteId: req.instituteId }) },
    include: CLASS_INCLUDE,
  });
  if (!cls) throw ApiError.notFound("Class not found");

  const owners = await ownersOf(cls.instituteId, await liveYearFor(cls.instituteId));
  // Only the row that holds the roster lists anybody.
  const students = owners.has(cls.id) ? await prisma.student.findMany({
    where: {
      instituteId: cls.instituteId,
      grade: cls.name,
      section: cls.section,
      ...(cls.branchId && { branchId: cls.branchId }),
    },
    select: { id: true, name: true, rollNo: true, code: true, status: true },
    orderBy: { rollNo: "asc" },
  }) : [];

  const slots = await prisma.timetableSlot.findMany({
    where: { instituteId: cls.instituteId, grade: cls.name, section: cls.section },
    include: {
      subject: { select: { id: true, name: true, color: true } },
      teacher: { select: { id: true, name: true } },
    },
    orderBy: [{ dayOfWeek: "asc" }, { period: "asc" }],
  });

  return ok(res, { ...(await withCounts(cls, owners)), students, timetable: slots });
});

/**
 * POST /api/classes
 *
 * The unique indexes on (institute, year, code) and (institute, year, name,
 * section) are the real guard; this check exists to turn the resulting P2002
 * into a message that names what clashed.
 */
export const createClass = asyncHandler(async (req, res) => {
  const { name, section, code, academicYear } = req.body;
  const branchId = req.body.branchId ?? null;

  // A code still has to be unique across the school for the year.
  const clash = await findClash(req.instituteId, academicYear, { name, section, code, branchId });
  if (clash) {
    throw ApiError.conflict(
      clash.on === "code"
        ? `Class code "${code}" is already used by ${clash.row.name} ${clash.row.section} in ${academicYear}`
        : `${name} ${section} already exists in ${academicYear} as "${clash.row.code}"`
    );
  }

  if (req.body.classTeacherId) await assertTeacher(req.body.classTeacherId, req.instituteId);
  await assertBranchInInstitute(branchId, req.instituteId);

  const cls = await prisma.academicClass.create({
    data: { ...req.body, instituteId: req.instituteId },
    include: CLASS_INCLUDE,
  });

  audit(req, { action: "class.create", entity: "AcademicClass", entityId: cls.id, meta: { code } });
  return created(res, await countsFor(cls), `${cls.name} ${cls.section} created`);
});

/** PATCH /api/classes/:id */
export const updateClass = asyncHandler(async (req, res) => {
  const existing = await prisma.academicClass.findFirst({
    where: { id: req.params.id, ...(req.instituteId && { instituteId: req.instituteId }) },
  });
  if (!existing) throw ApiError.notFound("Class not found");

  const next = { ...existing, ...req.body };
  const clash = await findClash(existing.instituteId, next.academicYear, next, existing.id);
  if (clash) {
    throw ApiError.conflict(
      `Another class in ${next.academicYear} already uses that ${clash.on === "code" ? "code" : "name and section"}`
    );
  }

  if (req.body.classTeacherId) await assertTeacher(req.body.classTeacherId, existing.instituteId);
  if (req.body.branchId !== undefined) await assertBranchInInstitute(req.body.branchId, existing.instituteId);

  /**
   * Renaming a class takes its class with it.
   *
   * A class holds no student rows: its roster is everyone whose grade and
   * section match its name and section. So changing either on the class alone
   * left every student behind under the old pair — the class emptied itself,
   * and thirty children ended up in a grade/section no class answers to,
   * invisible on the Classes screen and attached to no timetable.
   *
   * The register, the gradebook and the parent timetable all read that same
   * pair, so the rename has to carry the students and the timetable with it
   * or it is not a rename, it is a disappearance.
   */
  const moving =
    (req.body.name !== undefined && req.body.name !== existing.name) ||
    (req.body.section !== undefined && req.body.section !== existing.section);

  const [cls, movedStudents, movedSlots] = await prisma.$transaction(async (tx) => {
    const updated = await tx.academicClass.update({
      where: { id: existing.id },
      data: req.body,
      include: CLASS_INCLUDE,
    });

    if (!moving) return [updated, 0, 0];

    const was = { instituteId: existing.instituteId, grade: existing.name, section: existing.section };
    const now = { grade: updated.name, section: updated.section };

    const students = await tx.student.updateMany({ where: was, data: now });
    const slots = await tx.timetableSlot.updateMany({ where: was, data: now });
    return [updated, students.count, slots.count];
  });

  audit(req, {
    action: "class.update",
    entity: "AcademicClass",
    entityId: cls.id,
    ...(moving && { meta: { renamedFrom: `${existing.name} ${existing.section}`, movedStudents, movedSlots } }),
  });
  return ok(
    res,
    await countsFor(cls),
    moving && movedStudents
      ? `Class updated — ${plural(movedStudents, "student")} moved with it`
      : "Class updated"
  );
});

/**
 * PATCH /api/classes/:id/archive
 *
 * Archive rather than delete. A class is referenced by a term's timetable and
 * by the grade/section on every student who sat in it; removing the row would
 * strand that history for the sake of tidying a list.
 */
export const archiveClass = asyncHandler(async (req, res) => {
  const existing = await prisma.academicClass.findFirst({
    where: { id: req.params.id, ...(req.instituteId && { instituteId: req.instituteId }) },
  });
  if (!existing) throw ApiError.notFound("Class not found");

  const archive = req.body?.isArchived !== false;

  /**
   * A class with children still in it is not finished.
   *
   * Archiving hides the class but leaves every student carrying its
   * grade/section, so they end up in a class the admin can no longer see —
   * still on the roll, still marked present, and absent from the one screen
   * that lists classes. A class empties itself when its year is promoted out
   * of it, which is when archiving is the right thing to do.
   *
   * A graduated student has left the school, so they do not hold a class open.
   * Restoring is never blocked.
   */
  if (archive) {
    const inIt = await prisma.student.count({
      where: {
        instituteId: existing.instituteId,
        grade: existing.name,
        section: existing.section,
        status: { not: "GRADUATED" },
      },
    });
    if (inIt) {
      throw ApiError.badRequest(
        `${existing.name} ${existing.section} still has ${plural(inIt, "student")} in it. ` +
          `Promote them into next year, or move them to another class, and it will archive cleanly.`
      );
    }
  }

  const cls = await prisma.academicClass.update({
    where: { id: existing.id },
    data: { isArchived: archive },
    include: CLASS_INCLUDE,
  });

  audit(req, {
    action: archive ? "class.archive" : "class.restore",
    entity: "AcademicClass",
    entityId: cls.id,
  });
  return ok(res, await countsFor(cls), archive ? "Class archived" : "Class restored");
});

/**
 * POST /api/classes/:id/students — move students into this class.
 *
 * Writes the class's name/section onto each student, because that pair is what
 * the register, gradebook and parent timetable read. Students from another
 * institute are refused rather than silently skipped.
 */
export const assignStudents = asyncHandler(async (req, res) => {
  const cls = await prisma.academicClass.findFirst({
    where: { id: req.params.id, ...(req.instituteId && { instituteId: req.instituteId }) },
  });
  if (!cls) throw ApiError.notFound("Class not found");
  if (cls.isArchived) throw ApiError.badRequest("That class is archived — restore it before assigning students");

  /**
   * And it has to be a class the school is actually running.
   *
   * Moving a child into a 2024-25 class wrote that class's grade and section
   * onto them, so the register, the gradebook and their result card all moved
   * two years back without anything saying so. The year is the one thing the
   * grade/section pair cannot carry, which is exactly why it has to be checked
   * here rather than inferred later.
   */
  const liveYear = await liveYearFor(cls.instituteId);
  if (liveYear && cls.academicYear !== liveYear) {
    throw ApiError.badRequest(
      `${cls.name} ${cls.section} belongs to ${cls.academicYear}, and the school is running ${liveYear}. ` +
        `Assign them to a ${liveYear} class, or roll the session over first.`
    );
  }

  const { studentIds } = req.body;

  const students = await prisma.student.findMany({
    where: { id: { in: studentIds }, instituteId: cls.instituteId },
    select: { id: true },
  });
  if (students.length !== studentIds.length) {
    throw ApiError.badRequest("One or more of those students do not belong to this institute");
  }

  const { count } = await prisma.student.updateMany({
    where: { id: { in: students.map((s) => s.id) }, instituteId: cls.instituteId },
    data: { grade: cls.name, section: cls.section },
  });

  audit(req, {
    action: "class.assign_students",
    entity: "AcademicClass",
    entityId: cls.id,
    meta: { count },
  });

  return ok(res, await countsFor(cls), `${plural(count,"student")} moved into ${cls.name} ${cls.section}`);
});

/** A teacher must exist inside the same institute before being attached. */
async function assertTeacher(teacherId, instituteId) {
  const teacher = await prisma.teacher.findFirst({ where: { id: teacherId, instituteId } });
  if (!teacher) throw ApiError.badRequest("That teacher does not belong to this institute");
  return teacher;
}
