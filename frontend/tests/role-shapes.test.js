import { describe, it, expect } from "vitest";
import { dbForUser } from "../src/hooks/useDb.js";
import { toLegacyStudentSummary, toLegacyStudentFull } from "../src/adapters/legacy.js";

/**
 * One portal must never render on another portal's data.
 *
 * `useDb` used to replace a bare `db` once the new user's fetch returned,
 * which left one render where `user` was already the new person and `db` was
 * still the old one's. App.jsx gates only on `if (!db)`, so that render
 * reached a portal.
 *
 * It is fatal rather than cosmetic because the roles do not share a shape:
 * an admin's students come from `toLegacyStudentSummary`, a guardian's from
 * `toLegacyStudentFull`, and the parent portal reads fields only the second
 * one has. Found by signing in as a guardian on a machine where an admin
 * session was restored from storage — the guardian's first ever screen was
 * "Something went wrong".
 */

const raw = {
  id: "stu_1",
  name: "Ahmed Khan",
  grade: "Grade 6",
  section: "A",
  rollNo: "1",
  status: "ACTIVE",
  recentAssessments: [{ id: "a1", subject: "Mathematics", title: "Unit Test 1", obtained: 50, total: 50 }],
  fees: { paid: 5000, outstanding: 0, invoices: [] },
  attendance: { present: 1, absent: 1, late: 0, leave: 0, total: 2, rate: 50, week: [], monthly: [] },
  subjects: [],
  timetable: [],
  aiInsights: [],
};

describe("holding data back until it belongs to the person asking", () => {
  const loaded = { ownerId: "user_admin", data: { students: [] } };

  it("gives a person their own data", () => {
    expect(dbForUser({ id: "user_admin" }, loaded)).toBe(loaded.data);
  });

  it("gives a different person nothing, rather than the last person's", () => {
    expect(dbForUser({ id: "user_parent" }, loaded)).toBeNull();
  });

  it("gives a signed-out visitor nothing", () => {
    expect(dbForUser(null, loaded)).toBeNull();
    expect(dbForUser(undefined, loaded)).toBeNull();
  });

  it("survives being asked before anything has loaded", () => {
    expect(dbForUser({ id: "user_admin" }, { ownerId: null, data: null })).toBeNull();
    expect(dbForUser({ id: "user_admin" }, undefined)).toBeNull();
  });
});

describe("why the guard has to exist", () => {
  it("the two student shapes are not interchangeable", () => {
    const summary = toLegacyStudentSummary(raw);
    const full = toLegacyStudentFull(raw);

    // The parent portal reads these directly — `student.assessments.slice(0, 4)`
    // and friends — so a summary reaching it throws rather than rendering thin.
    const parentPortalReads = ["assessments", "att", "weekAtt", "monthlyAtt", "feeTotals", "aiRecs"];
    const missingFromSummary = parentPortalReads.filter((k) => summary[k] === undefined);

    expect(
      missingFromSummary.length,
      "if a summary gained every field the parent portal reads, this guard would be belt-and-braces rather than load-bearing — worth knowing"
    ).toBeGreaterThan(0);

    for (const key of parentPortalReads) {
      expect(full[key], `the full shape must carry ${key}`).toBeDefined();
    }
  });
});
