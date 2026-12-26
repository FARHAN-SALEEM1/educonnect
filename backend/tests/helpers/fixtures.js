import { prismaRaw } from "../../src/config/prisma.js";

/**
 * Is the demo seed actually in this database?
 *
 * Most specs here build a throwaway school in `beforeAll`, set a `seeded` flag,
 * and open every test with `if (skip()) return`. That exists so the suite can
 * stand down on a machine that was never seeded — a reasonable thing to want.
 *
 * The trouble is that the same flag goes false when a spec's *own* setup breaks,
 * and then every one of those early returns is reported as a passing test. A
 * file can go completely vacuous and still show a column of green ticks. That
 * happened in this repo on 2026-08-30: `removedteacher.test.js` was missing a
 * required field on one request, its whole setup failed, and it reported seven
 * passes — including four that were supposed to be catching a live bug. The bug
 * was real; the file simply never looked.
 *
 * This separates the two cases. No seed data — stand down, as intended. Seed
 * data present but `seeded` false — the setup broke, and the file must say so
 * rather than pass emptily.
 *
 * Used as:
 *
 *     it("built its fixtures", async () => {
 *       const { seedPresent } = await import("./helpers/fixtures.js");
 *       if (!(await seedPresent())) return;
 *       expect(seeded, "beforeAll did not complete …").toBe(true);
 *     });
 *
 * The import is dynamic so the guard is one self-contained block per file,
 * with nothing to add to the import list at the top.
 */
export const seedPresent = async () =>
  Boolean(
    await prismaRaw.institute.findFirst({
      where: { code: "INS001" },
      select: { id: true },
    })
  );

/**
 * Fail loudly when a spec's own setup did not complete.
 *
 * Most specs here build a throwaway school in `beforeAll` and set a local
 * `seeded` flag to false if any step of it fails. That flag used to be read as
 * `const skip = () => !seeded;`, and every `it` began `if (skip()) return;` —
 * so a broken setup turned the whole file into tests that ran, asserted
 * nothing, and reported "passed".
 *
 * That is not a theoretical worry. tests/audittrail.test.js was written, ran
 * green seven times out of seven, and was only found to be asserting nothing
 * when the code it covered was deliberately removed and the tests still
 * passed. The cause was one wrong route in the setup — `/api/enrollments`
 * instead of `/api/subjects/enroll` — which the silent guard swallowed.
 *
 * A suite that can quietly stop testing is worse than one that fails, because
 * the number at the bottom keeps saying everything is fine. So this throws.
 *
 * The specs assume a seeded local database, which is how this project is run
 * and what HANDOFF.md and the README describe; if the seed is missing, the
 * right answer is to say so, not to pass.
 */
export const requireSetup = (seeded, spec) => {
  if (!seeded) {
    throw new Error(
      `${spec}: setup did not complete, so these tests assert nothing. ` +
        `Check the database is seeded (npm run db:seed) and that every request ` +
        `in beforeAll still has the route and payload it expects.`
    );
  }
  return false;
};
