import { prismaRaw } from "../config/prisma.js";

/**
 * Human-friendly sequential codes (INS001, STU001, TCH001, PAR001).
 * Codes are unique per institute, so each school starts its own numbering.
 *
 * These deliberately use `prismaRaw`, the client *without* the soft-delete
 * read filter. A deleted row keeps its code — the unique index on
 * (instituteId, code) still holds it — so numbering off a filtered count made
 * the next code collide with a deleted one and every create failed with
 * "A record with this instituteId, code already exists". Deleting a single
 * teacher was enough to make adding teachers impossible from then on.
 *
 * Taking the highest code ever issued, rather than counting rows, also
 * survives the gaps that deletes leave behind.
 */
const pad = (n, width = 3) => String(n).padStart(width, "0");

/** Highest numeric suffix already issued for this prefix, including deleted rows. */
async function highestIssued(model, where) {
  const rows = await prismaRaw[model].findMany({ where, select: { code: true } });
  return rows.reduce((max, { code }) => {
    const n = Number.parseInt(String(code ?? "").replace(/^\D+/, ""), 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
}

/**
 * The next `count` codes in a series, for bulk paths that create many rows at
 * once and can't call the single-code helpers per row inside a transaction.
 */
export async function reserveCodes(model, prefix, where, count) {
  const start = await highestIssued(model, where);
  return Array.from({ length: count }, (_, i) => `${prefix}${pad(start + i + 1)}`);
}

export async function nextInstituteCode() {
  return `INS${pad((await highestIssued("institute", {})) + 1)}`;
}

export async function nextStudentCode(instituteId) {
  return `STU${pad((await highestIssued("student", { instituteId })) + 1)}`;
}

export async function nextTeacherCode(instituteId) {
  return `TCH${pad((await highestIssued("teacher", { instituteId })) + 1)}`;
}

export async function nextParentCode(instituteId) {
  return `PAR${pad((await highestIssued("parent", { instituteId })) + 1)}`;
}

/** Did this unique-constraint failure land on the generated code column? */
const clashedOnCode = (e) => {
  if (e?.code !== "P2002") return false;
  const target = e?.meta?.target;
  const fields = Array.isArray(target) ? target : [target];
  return fields.some((f) => String(f ?? "").toLowerCase().includes("code"));
};

/**
 * Issue a code and use it, trying again if somebody else took it first.
 *
 * Every generator above reads the highest code issued so far and adds one.
 * That is two steps, and nothing holds the series between them, so two
 * admissions arriving together both read the same highest and both ask for
 * the same next code. One wins and the rest fail on the unique index — six
 * simultaneous admissions produced one student and five rejections.
 *
 * Those rejections read "That code is already in use", which names something
 * the admin never typed and cannot change: the code is ours, not theirs. On
 * a busy admission morning with two clerks at two desks, that is a dead end
 * with no instruction in it.
 *
 * A clash here means "take the next number", so that is what this does. The
 * code is re-read each time round, after the winner has committed, so the
 * second attempt sees the number that was actually taken. The loop is bounded
 * and gives up to the real error rather than spinning — and a P2002 on
 * anything else, such as a roll number the admin really did type twice, is
 * re-thrown untouched on the first go.
 */
export async function withFreshCode(next, create, attempts = 6) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await create(await next());
    } catch (e) {
      if (attempt >= attempts - 1 || !clashedOnCode(e)) throw e;
      // A short, growing pause: the winner's transaction has to commit before
      // re-reading the series can give a different answer.
      await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
    }
  }
}
