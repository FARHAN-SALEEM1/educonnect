import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { useChild } from "../../src/child";
import { day } from "../../src/dates";
import { t, tn, tv, useLang } from "../../src/i18n";
import { T } from "../../src/theme";
import { Card, Empty, Pill, Screen, SectionTitle } from "../../src/ui";

/**
 * The result card, as a guardian reads it on a phone.
 *
 * The web portal has had this since it was written; the app has not, so a
 * guardian with no computer could see this month's marks and never the
 * document the school actually issues — the one with the rank, the pass
 * verdict and the attendance on it. That is the half of the product most
 * households here have.
 *
 * Not a copy of the web layout. That card is built to be printed: terms run
 * as columns across an A4 page. Three columns on a 375pt screen would be
 * unreadable, so each subject's terms stack underneath it instead. The
 * figures are the same ones, from the same endpoint — only the arrangement
 * is the phone's.
 *
 * There is deliberately no download or share button. Nothing here can
 * produce the PDF the web prints, and a button that looks like it can is
 * worse than none: a guardian would tap it before a meeting and arrive with
 * nothing.
 */

type Term = { name: string; sequence: number; weightage: number | null; score: number | null;
  marks: { obtained: number; total: number } | null };

type Subject = {
  name: string;
  teacher: string;
  score: number | null;
  grade: string | null;
  passed: boolean | null;
  marks: { obtained: number; total: number } | null;
  marksAverage: number | null;
  previousScore: number | null;
  assessmentCount: number;
  terms: Term[] | null;
};

type Report = {
  institute: { name: string; city?: string | null; logo?: string | null };
  session?: { name: string } | null;
  sessions?: Array<{ name: string; isCurrent: boolean }>;
  student: {
    name: string; code?: string; grade?: string; section?: string;
    rollNo?: string | null; dob?: string | null; bloodGroup?: string | null;
  };
  term?: string | null;
  terms?: Array<{ name: string }>;
  average: number | null;
  overallGrade: string | null;
  rank: number | null;
  classSize: number | null;
  result: {
    passingPercentage: number; subjectsPassed: number;
    subjectsFailed: number; subjectsJudged: number; passed: boolean;
  } | null;
  attendance: { present: number; absent: number; late: number; leave: number;
    total: number; rate: number | null };
  subjects: Subject[];
  fees: Array<{ status: string; amount: number; lateFee?: number | null;
    discount?: number | null; paidAmount?: number | null }>;
};

const bandColour = (pct: number | null) =>
  pct == null ? T.muted
    : pct >= 80 ? T.success : pct >= 60 ? T.forest : pct >= 40 ? T.warning : T.danger;

const rupees = (n: number) => `Rs. ${Math.round(n).toLocaleString("en-PK")}`;

export default function ResultCard() {
  useLang();
  const { child } = useChild();
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /**
   * Which reporting period the card covers; empty is the whole year, which
   * is what it opens on.
   *
   * The term's NAME, not its id, even though the payload carries both and
   * the id is the obvious choice. `resolveTerm` looks a term up by name
   * within the session, because a school names its own terms and may rename
   * them; the web card sends the name too. Sending the id returns 404 on
   * every period — which is exactly what this did at first.
   */
  const [term, setTerm] = useState("");

  const load = useCallback(() => {
    if (!child) {
      setData(null);
      setLoading(false);
      return Promise.resolve();
    }
    setError(null);
    return api
      .get(`/students/${child.id}/report`, term ? { term } : undefined)
      .then((d: Report) => setData(d))
      .catch((e) => setError(e?.message ?? t("Could not load the result card.")))
      .finally(() => setLoading(false));
  }, [child?.id, term]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  /**
   * Switching child mid-view would otherwise keep a term chosen from the
   * other one's card, and the server would answer for a term this child's
   * year may not have.
   */
  useEffect(() => {
    setTerm("");
  }, [child?.id]);

  const r = data;

  /**
   * Whether the term breakdown is worth drawing at all.
   *
   * A term only holds a score once a teacher files marks against that
   * exam term; marks entered without one belong to the year. So in a
   * school that does not use exam terms — or in September, before the
   * first one — every row would read "not marked", and a six-subject card
   * grew eighteen lines that said nothing. The web card guards its term
   * columns the same way and for the same reason.
   */
  const anyTermMarked = (r?.subjects ?? []).some((x) =>
    x.terms?.some((y) => y.score != null)
  );

  /**
   * A period the school has not graded yet.
   *
   * The server answers a term card with every subject the child takes and
   * no score against any of them, which drew six rows of "—" under a
   * heading that promised marks. Nothing was broken and nothing said so.
   * Picking "Mid Term" in October should say the marks are not in, not
   * leave a guardian counting dashes.
   */
  const nothingMarked =
    !!r?.subjects.length && r.subjects.every((x) => x.score == null);


  const att = r?.attendance;

  /**
   * What is still owed, by the same arithmetic the fees screen uses: the
   * invoice plus any late fee, less whatever has been discounted or already
   * paid. A waived invoice owes nothing.
   */
  const outstanding = (r?.fees ?? [])
    .filter((f) => f.status !== "PAID" && f.status !== "WAIVED")
    .reduce(
      (sum, f) =>
        sum + Number(f.amount || 0) + Number(f.lateFee || 0)
        - Number(f.discount || 0) - Number(f.paidAmount || 0),
      0
    );

  return (
    <Screen
      title={t("Result Card")}
      subtitle={child ? `${child.name} · ${child.grade} ${child.section}` : undefined}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      {!r ? (
        <Empty text={t("No result card to show yet.")} />
      ) : (
        <>
          <Card style={{ backgroundColor: T.forest, borderColor: T.forest }}>
            <Text style={s.school}>
              {r.institute.logo ? `${r.institute.logo} ` : ""}{r.institute.name}
            </Text>
            {r.institute.city ? <Text style={s.city}>{r.institute.city}</Text> : null}
            <View style={s.rule} />
            <Text style={s.name}>{r.student.name}</Text>
            {/**
             * The grade this card covers, not the one the child is in today.
             * They differ the moment a child is promoted, and a card headed
             * with this year's class over last year's marks would be wrong
             * in the way nobody notices until a parent does.
             */}
            <Text style={s.meta}>
              {[r.student.grade && `${r.student.grade}${r.student.section ? ` ${r.student.section}` : ""}`,
                r.student.rollNo && `${t("Roll")} ${r.student.rollNo}`,
                r.session?.name]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
          </Card>

          {/* A term card is one reporting period; the year card is all of them. */}
          {r.terms?.length ? (
            <View style={s.terms}>
              {[{ name: "" }, ...r.terms].map((x) => {
                const on = term === x.name;
                return (
                  <TouchableOpacity
                    key={x.name || "all"}
                    onPress={() => setTerm(x.name)}
                    activeOpacity={0.8}
                    style={[s.term, on && s.termOn]}
                  >
                    <Text style={[s.termText, on && s.termTextOn]}>
                      {x.name ? t(x.name) : t("Whole year")}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <Card>
            <View style={s.headline}>
              {/* Three of this card's labels are words the dictionary already
                  holds in sentence case. Urdu has no case for `toUpperCase`
                  to act on, so reusing them beats a second ATTENDANCE entry
                  that has to be kept in step with the first by hand. */}
              <View style={s.headCell}>
                <Text style={s.headLabel}>{t("Average").toUpperCase()}</Text>
                <Text style={[s.headValue, { color: bandColour(r.average) }]}>
                  {r.average == null ? "—" : `${Math.round(r.average)}%`}
                </Text>
              </View>
              <View style={s.headCell}>
                <Text style={s.headLabel}>{t("GRADE")}</Text>
                <Text style={[s.headValue, { color: bandColour(r.average) }]}>
                  {r.overallGrade ?? "—"}
                </Text>
              </View>
              <View style={s.headCell}>
                <Text style={s.headLabel}>{t("POSITION")}</Text>
                <Text style={s.headValue}>
                  {r.rank == null ? "—" : r.rank}
                  {r.rank != null && r.classSize ? (
                    <Text style={s.of}>{` / ${r.classSize}`}</Text>
                  ) : null}
                </Text>
              </View>
            </View>

            {/**
             * The verdict and what stands behind it. A bare "Passed" invites
             * the question the next line answers, and the pass mark is the
             * school's own — printing it means a guardian is not left to
             * assume the common 33.
             */}
            {r.result ? (
              <View style={s.verdict}>
                <Pill
                  label={r.result.passed ? t("PASSED") : t("NOT PASSED")}
                  colour={r.result.passed ? T.success : T.danger}
                />
                <Text style={s.verdictNote}>
                  {tv("{n} of {v} subjects passed", r.result.subjectsPassed, r.result.subjectsJudged)}
                  {"  ·  "}
                  {tn("pass mark {n}%", r.result.passingPercentage)}
                </Text>
              </View>
            ) : null}
          </Card>

          {att && att.total > 0 ? (
            <>
              <SectionTitle>{t("Attendance").toUpperCase()}</SectionTitle>
              <Card>
                <Text style={[s.rate, { color: bandColour(att.rate) }]}>
                  {att.rate == null ? "—" : `${Math.round(att.rate)}%`}
                </Text>
                <Text style={s.rateNote}>
                  {tv("{n} of {v} days", att.present + att.late, att.total)}
                </Text>
                <View style={s.counts}>
                  {([["present", att.present], ["absent", att.absent],
                     ["late", att.late], ["leave", att.leave]] as const).map(([k, v]) => (
                    <View key={k} style={s.count}>
                      <Text style={s.countValue}>{v}</Text>
                      <Text style={s.countLabel}>{t(k).toUpperCase()}</Text>
                    </View>
                  ))}
                </View>
              </Card>
            </>
          ) : null}

          <SectionTitle>{t("SUBJECTS")}</SectionTitle>
          {!r.subjects.length || nothingMarked ? (
            <Empty text={t("No marks were recorded for this period.")} />
          ) : (
            r.subjects.map((sub) => (
              <Card key={sub.name}>
                <View style={s.subHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.subject}>{sub.name}</Text>
                    {sub.teacher ? <Text style={s.teacher}>{sub.teacher}</Text> : null}
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={[s.subScore, { color: bandColour(sub.score) }]}>
                      {sub.score == null ? "—" : `${Math.round(sub.score)}%`}
                    </Text>
                    {sub.grade ? <Pill label={sub.grade} colour={bandColour(sub.score)} /> : null}
                  </View>
                </View>

                {/* What the percentage is made of — "82 / 100" is the figure a
                    guardian checks against the paper the child brought home. */}
                {sub.marks ? (
                  <Text style={s.marks}>
                    {`${sub.marks.obtained} / ${sub.marks.total}`}
                    {sub.assessmentCount
                      ? `  ·  ${tn(sub.assessmentCount === 1 ? "from {n} assessment" : "from {n} assessments", sub.assessmentCount)}`
                      : ""}
                  </Text>
                ) : null}

                {/**
                 * Terms stacked, not columned. The web lays these across the
                 * page because it is printing; here they are rows, which is
                 * the only honest way to fit three of them on a phone.
                 */}
                {anyTermMarked && sub.terms?.length ? (
                  <View style={s.termRows}>
                    {sub.terms.map((x) => (
                      <View key={x.name} style={s.termRow}>
                        <Text style={s.termName}>{t(x.name)}</Text>
                        <Text style={s.termScore}>
                          {x.score == null ? t("not marked") : `${Math.round(x.score)}%`}
                          {x.marks ? (
                            <Text style={s.termMarks}>{`  ${x.marks.obtained}/${x.marks.total}`}</Text>
                          ) : null}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Card>
            ))
          )}

          {outstanding > 0 ? (
            <>
              <SectionTitle>{t("Fees").toUpperCase()}</SectionTitle>
              <Card>
                <Text style={[s.rate, { color: T.clay }]}>{rupees(outstanding)}</Text>
                <Text style={s.rateNote}>{t("Outstanding for this period")}</Text>
              </Card>
            </>
          ) : null}

          <Text style={s.issued}>
            {t("Issued")} {day(new Date().toISOString())}
          </Text>
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  school: { color: "#fff", fontSize: 17, fontWeight: "800" },
  city: { color: "#FFFFFFB3", fontSize: 12, marginTop: 2 },
  rule: { height: 1, backgroundColor: "#FFFFFF33", marginVertical: 12 },
  name: { color: "#fff", fontSize: 20, fontWeight: "800" },
  meta: { color: "#FFFFFFCC", fontSize: 12, marginTop: 4 },

  terms: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  term: { paddingVertical: 7, paddingHorizontal: 13, borderRadius: 999,
    borderWidth: 1, borderColor: T.border, backgroundColor: T.card },
  termOn: { backgroundColor: T.forest, borderColor: T.forest },
  termText: { fontSize: 12.5, fontWeight: "700", color: T.muted },
  termTextOn: { color: "#fff" },

  headline: { flexDirection: "row" },
  headCell: { flex: 1, alignItems: "center" },
  headLabel: { fontSize: 10, fontWeight: "800", color: T.muted, letterSpacing: 0.8 },
  headValue: { fontSize: 24, fontWeight: "800", color: T.ink, marginTop: 4 },
  of: { fontSize: 14, fontWeight: "700", color: T.muted },

  verdict: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: T.border,
    alignItems: "center", gap: 6 },
  verdictNote: { fontSize: 12, color: T.muted, textAlign: "center" },

  rate: { fontSize: 28, fontWeight: "800" },
  rateNote: { fontSize: 12.5, color: T.muted, marginTop: 2 },
  counts: { flexDirection: "row", marginTop: 14, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: T.border },
  count: { flex: 1, alignItems: "center" },
  countValue: { fontSize: 17, fontWeight: "800", color: T.ink },
  countLabel: { fontSize: 9.5, fontWeight: "700", color: T.muted, marginTop: 2, letterSpacing: 0.6 },

  subHead: { flexDirection: "row", alignItems: "flex-start" },
  subject: { fontSize: 15, fontWeight: "800", color: T.ink },
  teacher: { fontSize: 12, color: T.muted, marginTop: 2 },
  subScore: { fontSize: 19, fontWeight: "800" },
  marks: { fontSize: 12.5, color: T.muted, marginTop: 8, fontWeight: "600" },

  termRows: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: T.border, gap: 6 },
  termRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  termName: { fontSize: 12.5, color: T.muted, fontWeight: "600" },
  termScore: { fontSize: 12.5, color: T.ink, fontWeight: "700" },
  termMarks: { color: T.muted, fontWeight: "600" },

  issued: { fontSize: 11.5, color: T.muted, textAlign: "center", marginTop: 18, marginBottom: 6 },
});
