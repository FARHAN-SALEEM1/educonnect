import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { api } from "../../src/api";
import { ChildPicker, useChild } from "../../src/child";
import {
  aiScoreFrom,
  aiScoreLabel,
  hasAnyMark,
  projectedAverage,
  severityLabel,
  type Insight,
  type SubjectRow,
} from "../../src/insight";
import { t, tn, tv, useLang } from "../../src/i18n";
import { T } from "../../src/theme";
import { Card, Empty, Pill, Screen, SectionTitle, Stat } from "../../src/ui";

type Child = { id: string; name: string; subjects: SubjectRow[]; insights: Insight[] };

/**
 * The AI tab the web portal has, on a phone.
 *
 * Every figure here is the engine's own output, derived by the rule in
 * src/insight.ts — the same rule the web adapter uses, so the two portals
 * cannot disagree about one child.
 */
export default function ParentAi() {
  useLang();
  const { child } = useChild();
  const [rows, setRows] = useState<Child[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return api
      .parentDashboard()
      .then((d: { children?: Child[] }) => setRows(d?.children ?? []))
      .catch((e) => setError(e?.message ?? t("Could not load the AI report.")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const row = rows.find((c) => c.id === child?.id) ?? rows[0];
  const subjects = row?.subjects ?? [];
  const insights = row?.insights ?? [];
  const marked = hasAnyMark(subjects);
  const score = aiScoreFrom(insights, marked);
  const label = aiScoreLabel(score);
  const projected = projectedAverage(subjects);
  const tone = score == null ? T.muted : score >= 75 ? T.success : score >= 60 ? T.warning : T.danger;

  // Subjects the engine has not forecast are shown without a prediction
  // rather than with their current mark dressed up as one.
  const forecast = subjects.filter((s) => s.predicted !== null && s.predicted !== undefined);

  return (
    <Screen
      title={t("AI report")}
      subtitle={row?.name}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <ChildPicker />

      {!row ? (
        <Empty text={t("No children are linked to your account yet.")} />
      ) : (
        <>
          <Card>
            <View style={s.head}>
              <Text style={s.cardTitle}>{t("Academic standing")}</Text>
              <Pill label={t(label).toUpperCase()} colour={tone} />
            </View>
            <View style={s.statRow}>
              <Stat
                label={t("AI Score")}
                value={score == null ? "\u2014" : `${score} / 100`}
                tone={tone}
                note={
                  marked ? t("100 less one deduction per concern") : t("Nothing marked yet")
                }
              />
              {projected != null ? (
                <Stat
                  label={t("Projected")}
                  value={`${projected}%`}
                  tone={T.ink}
                  note={tn(
                    forecast.length === 1
                      ? "Mean of {n} forecast subject"
                      : "Mean of {n} forecast subjects",
                    forecast.length
                  )}
                />
              ) : null}
            </View>
          </Card>

          <SectionTitle>{t("PER-SUBJECT PREDICTIONS")}</SectionTitle>
          {subjects.length === 0 ? (
            <Empty text={t("No subjects are enrolled for this child yet.")} />
          ) : (
            <Card style={{ paddingVertical: 4 }}>
              {subjects.map((sub, i) => {
                const now = sub.score ?? null;
                const pred = sub.predicted ?? null;
                /**
                 * Which way the forecast points, compared on the figures
                 * actually printed.
                 *
                 * This was `pred > now`, so a subject holding steady was
                 * painted the same red as one falling away — and because
                 * both numbers are rounded for the screen, two rows reading
                 * an identical "Now 73%  →  73%" came out in different
                 * colours on decimals the reader cannot see. The Grades tab
                 * has always had three answers; so does this one now.
                 */
                const move =
                  pred == null || now == null ? 0 : Math.round(pred) - Math.round(now);
                return (
                  <View key={`${sub.name}-${i}`} style={s.subRow}>
                    <View style={[s.chip, { backgroundColor: `${sub.color ?? T.forest}18` }]}>
                      <Text style={[s.chipText, { color: sub.color ?? T.forest }]}>
                        {sub.grade ?? "\u2014"}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.subName}>{sub.name}</Text>
                      <Text style={s.subNote}>
                        {now == null
                          ? t("Not marked yet")
                          : tn("Now {n}%", Math.round(now))}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text
                        style={[
                          s.pred,
                          {
                            color:
                              pred == null || move === 0
                                ? T.muted
                                : move > 0
                                  ? T.success
                                  : T.danger,
                          },
                        ]}
                      >
                        {pred == null ? "\u2014" : `${Math.round(pred)}%`}
                      </Text>
                      <Text style={s.subNote}>
                        {pred == null ? t("No forecast") : move === 0 ? t("Steady") : t("Predicted")}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </Card>
          )}

          <SectionTitle>{t("WHAT THE ENGINE NOTICED")}</SectionTitle>
          {insights.length === 0 ? (
            <Empty text={t("Nothing flagged. Insights appear once marks and attendance build up.")} />
          ) : (
            insights.map((ins, i) => {
              const sev = ins.severity ?? 1;
              const c = sev >= 3 ? T.danger : sev === 2 ? T.warning : T.blue;
              return (
                <Card key={ins.id ?? i}>
                  <View style={s.head}>
                    <Text style={s.insSubject}>{ins.subject?.name ?? t("General")}</Text>
                    <Pill label={t(severityLabel(sev))} colour={c} />
                  </View>
                  <Text style={s.insText}>{ins.message}</Text>
                </Card>
              );
            })
          )}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: T.ink },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  subRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: T.border,
  },
  chip: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  chipText: { fontSize: 12, fontWeight: "800" },
  subName: { fontSize: 14, fontWeight: "700", color: T.ink },
  subNote: { fontSize: 11, color: T.muted, marginTop: 2 },
  pred: { fontSize: 19, fontWeight: "800" },
  insSubject: { fontSize: 14, fontWeight: "700", color: T.ink },
  insText: { fontSize: 13, color: T.muted, lineHeight: 20 },
});
