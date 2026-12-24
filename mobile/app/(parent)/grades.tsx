import { useCallback, useEffect, useState } from "react";
import { Link } from "expo-router";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { ChildPicker, useChild } from "../../src/child";
import { t, useLang } from "../../src/i18n";
import { T } from "../../src/theme";
import { Card, Empty, Pill, Screen, SectionTitle } from "../../src/ui";

type Subject = {
  subjectId: string;
  name: string;
  colour?: string;
  color?: string;
  teacher: string;
  score: number;
  previousScore?: number;
  grade: string;
  predicted?: number;
  trend?: number;
  assessments: Array<{
    id: string;
    title: string;
    type: string;
    obtained: number;
    total: number;
    percentage: number;
    takenOn: string;
  }>;
};

const gradeColour = (pct: number) =>
  pct >= 80 ? T.success : pct >= 60 ? T.forest : pct >= 40 ? T.warning : T.danger;

export default function Grades() {
  useLang();
  const { child } = useChild();
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [average, setAverage] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!child) {
      setLoading(false);
      return Promise.resolve();
    }
    setError(null);
    return api
      .get(`/students/${child.id}`)
      .then((d: { subjects: Subject[]; average: number }) => {
        setSubjects(d.subjects ?? []);
        setAverage(d.average ?? null);
      })
      .catch((e) => setError(e?.message ?? t("Could not load the result card.")))
      .finally(() => setLoading(false));
  }, [child?.id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  return (
    <Screen
      title={t("Grades")}
      subtitle={child ? `${child.name} · ${child.grade} ${child.section}` : undefined}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <ChildPicker />

      {average != null ? (
        <Card style={{ backgroundColor: T.forest, borderColor: T.forest }}>
          <Text style={s.bigLabel}>{t("OVERALL AVERAGE")}</Text>
          <Text style={s.big}>{Math.round(average)}%</Text>
          <Text style={s.bigNote}>{t("Across every subject with marks recorded")}</Text>
        </Card>
      ) : null}

      {/**
       * The formal document, where the web portal also keeps it: a guardian
       * looking at marks is the one who wants the card with the rank and the
       * pass verdict on it. Offered even with nothing marked yet — the card
       * still carries attendance, and an empty one is an answer too.
       */}
      <Link href="/report" asChild>
        <TouchableOpacity style={s.cardLink} activeOpacity={0.8}>
          <View style={{ flex: 1 }}>
            <Text style={s.cardLinkTitle}>{t("See the full result card")}</Text>
            <Text style={s.cardLinkNote}>{t("Marks, attendance and position")}</Text>
          </View>
          <Text style={s.cardLinkChev}>{"\u203A"}</Text>
        </TouchableOpacity>
      </Link>

      {!subjects?.length ? (
        <Empty
          text={t(
            "No marks have been recorded yet. They appear here as soon as a teacher enters them."
          )}
        />
      ) : (
        subjects.map((sub) => {
          const colour = sub.color ?? sub.colour ?? T.forest;
          const trend = sub.trend ?? 0;
          return (
            <Card key={sub.subjectId}>
              <View style={s.head}>
                <View style={{ flex: 1 }}>
                  <View style={s.titleRow}>
                    <View style={[s.dot, { backgroundColor: colour }]} />
                    <Text style={s.subject}>{sub.name}</Text>
                  </View>
                  <Text style={s.teacher}>{sub.teacher}</Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={[s.score, { color: gradeColour(sub.score) }]}>
                    {Math.round(sub.score)}%
                  </Text>
                  <Pill label={sub.grade} colour={gradeColour(sub.score)} />
                </View>
              </View>

              {/**
               * Predicted score and trend come from the same regression the
               * web portal shows, so a parent who looks at both sees one
               * number, not two that disagree.
               */}
              {sub.predicted != null ? (
                <View style={s.predictRow}>
                  <Text style={s.predictText}>
                    {t("Predicted next:")}{" "}
                    <Text style={{ fontWeight: "800", color: T.ink }}>{Math.round(sub.predicted)}%</Text>
                  </Text>
                  {trend !== 0 ? (
                    <Text style={[s.trend, { color: trend > 0 ? T.success : T.danger }]}>
                      {trend > 0 ? "▲" : "▼"} {Math.abs(Math.round(trend))} pts
                    </Text>
                  ) : (
                    <Text style={[s.trend, { color: T.muted }]}>— steady</Text>
                  )}
                </View>
              ) : null}

              {sub.assessments?.length ? (
                <View style={s.assessments}>
                  {sub.assessments.slice(0, 4).map((a) => (
                    <View key={a.id} style={s.assessmentRow}>
                      <Text style={s.assessmentTitle} numberOfLines={1}>
                        {a.title}
                      </Text>
                      <Text style={s.assessmentMark}>
                        {a.obtained}/{a.total}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>
          );
        })
      )}

      {subjects?.length ? <SectionTitle>Pull down to refresh</SectionTitle> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  cardLink: { flexDirection: "row", alignItems: "center", backgroundColor: T.card,
    borderWidth: 1, borderColor: T.border, borderRadius: 14, padding: 16, marginBottom: 14 },
  cardLinkTitle: { fontSize: 14.5, fontWeight: "800", color: T.ink },
  cardLinkNote: { fontSize: 12, color: T.muted, marginTop: 2 },
  cardLinkChev: { fontSize: 20, color: T.muted, marginLeft: 10 },
  bigLabel: { color: T.lightMint, fontSize: 11, fontWeight: "700", letterSpacing: 0.6 },
  big: { color: "#fff", fontSize: 40, fontWeight: "800", marginTop: 2 },
  bigNote: { color: T.lightMint, fontSize: 12, marginTop: 2 },
  head: { flexDirection: "row", alignItems: "flex-start" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  subject: { fontSize: 16, fontWeight: "800", color: T.ink },
  teacher: { fontSize: 12, color: T.muted, marginTop: 2, marginLeft: 18 },
  score: { fontSize: 22, fontWeight: "800", marginBottom: 4 },
  predictRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
  predictText: { fontSize: 13, color: T.muted },
  trend: { fontSize: 13, fontWeight: "700" },
  assessments: { marginTop: 12, gap: 6 },
  assessmentRow: { flexDirection: "row", justifyContent: "space-between" },
  assessmentTitle: { fontSize: 13, color: T.muted, flex: 1, marginRight: 12 },
  assessmentMark: { fontSize: 13, fontWeight: "700", color: T.ink },
});
