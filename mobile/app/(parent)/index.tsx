import { Link, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { ChildPicker, useChild } from "../../src/child";
import {
  aiScoreFrom,
  aiScoreLabel,
  hasAnyMark,
  projectedAverage,
  type Insight,
  type SubjectRow,
} from "../../src/insight";
import { t, tv, useLang } from "../../src/i18n";
import { useSession } from "../../src/session";
import { T, rupees, statusColour } from "../../src/theme";
import { Card, Empty, Pill, SectionTitle, Screen, Stat } from "../../src/ui";

type Dash = {
  parent: { name: string; institute: { name: string } };
  kpis: { children: number; unreadMessages: number; totalOutstanding: number; averageAttendance: number };
  children: Array<{
    id: string;
    name: string;
    grade: string;
    section: string;
    rollNo: string;
    average: number;
    subjects: SubjectRow[];
    attendance: { rate: number; present: number; absent: number; late: number; total: number };
    fees: { outstanding?: number; pending?: number };
    insights: Insight[];
  }>;
};

/** Children already sent for an insight run, kept across reloads. */
const asked = new Set<string>();

export default function ParentDashboard() {
  useLang();
  const { user, signOut } = useSession();
  const { child } = useChild();
  const [data, setData] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return api
      .parentDashboard()
      .then(setData)
      .catch((e) => setError(e?.message ?? t("Could not load the dashboard.")))
      .finally(() => setLoading(false));
  }, []);

  /**
   * Reload whenever this screen comes back into view.
   *
   * The tab bar keeps every screen mounted, so a single load on mount meant
   * the dashboard went on showing the numbers it fetched when the app
   * started. Read a message and come back and it still said one unread,
   * directly contradicting the Messages tab a thumb's width below it.
   * Pull-to-refresh fixed it, but only for a reader who thought to try.
   */
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );


  const row = data?.children.find((c) => c.id === child?.id) ?? data?.children[0];

  /**
   * The API sends insight rows, not a score. This screen used to read an
   * `aiScore` field off the first row — a field `AiInsight` has never had —
   * so every child was shown a flat 0 out of 100. The score is derived, by
   * the same rule the web portal uses, in src/insight.ts.
   */
  const insights = row?.insights ?? [];
  const marked = hasAnyMark(row?.subjects ?? []);

  /**
   * Make sure the insight engine has in fact run for this child.
   *
   * Marks but no insights means it has not run, not that it ran and found
   * nothing — and an empty list is drawn as "Nothing flagged" beside a score
   * of 100, so the silence would reach a guardian as good news. Matches the
   * web portal.
   */
  useEffect(() => {
    if (!row?.id || asked.has(row.id)) return;
    if (!hasAnyMark(row.subjects ?? []) || (row.insights ?? []).length) return;
    asked.add(row.id);
    api
      .refreshInsights(row.id)
      .then(() => load())
      .catch(() => {});
  }, [row, load]);
  const score = aiScoreFrom(insights, marked);
  const label = aiScoreLabel(score);
  const projected = projectedAverage(row?.subjects ?? []);
  const scoreTone =
    score == null ? T.muted : score >= 75 ? T.success : score >= 60 ? T.warning : T.danger;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <Screen
      title={`${t(greeting)}, ${String(user?.name ?? "").split(" ")[0]}.`}
      subtitle={data?.parent?.institute?.name}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <ChildPicker />

      {!row ? (
        <Empty text={t("No children are linked to your account yet. Ask the school office to link them.")} />
      ) : (
        <>
          <Card>
            <Text style={s.childName}>{row.name}</Text>
            <Text style={s.childClass}>
              {row.grade} {row.section} · {t("Roll")} {row.rollNo}
            </Text>
            <View style={s.statRow}>
              <Stat
                label={t("Average")}
                value={`${Math.round(row.average ?? 0)}%`}
                tone={T.forest}
                note={t("Across all subjects")}
              />
              <Stat
                label={t("Attendance")}
                value={`${Math.round(row.attendance?.rate ?? 0)}%`}
                tone={(row.attendance?.rate ?? 0) >= 85 ? T.success : T.warning}
                note={tv("{n} of {v} days", row.attendance?.present ?? 0, row.attendance?.total ?? 0)}
              />
            </View>
          </Card>

          <Card>
            <View style={s.cardHead}>
              <Text style={s.cardTitle}>{t("AI insight")}</Text>
              <Pill label={t(label).toUpperCase()} colour={scoreTone} />
            </View>
            <View style={s.statRow}>
              <Stat
                label={t("AI Score")}
                value={score == null ? "\u2014" : `${score} / 100`}
                tone={scoreTone}
                note={marked ? t("Out of 100") : t("Nothing marked yet")}
              />
              {projected != null ? (
                <Stat
                  label={t("Projected")}
                  value={`${projected}%`}
                  tone={T.ink}
                  note={t("Across forecast subjects")}
                />
              ) : null}
            </View>
            <Link href="/ai" asChild>
              <TouchableOpacity style={s.more} activeOpacity={0.7}>
                <Text style={s.moreText}>{`${t("See the full AI report")} \u203A`}</Text>
              </TouchableOpacity>
            </Link>
          </Card>

          <SectionTitle>{t("ATTENDANCE THIS SESSION")}</SectionTitle>
          <Card>
            <View style={s.attRow}>
              {(["present", "absent", "late", "leave"] as const).map((k) => (
                <View key={k} style={s.attCell}>
                  <Text style={[s.attValue, { color: statusColour(k) }]}>
                    {(row.attendance as never as Record<string, number>)?.[k] ?? 0}
                  </Text>
                  <Text style={s.attLabel}>{t(k).toUpperCase()}</Text>
                </View>
              ))}
            </View>
          </Card>

          <SectionTitle>{t("SCHOOL AT A GLANCE")}</SectionTitle>
          <Card>
            <View style={s.statRow}>
              <Stat
                label={t("Fees due")}
                value={rupees(data?.kpis?.totalOutstanding)}
                tone={(data?.kpis?.totalOutstanding ?? 0) > 0 ? T.clay : T.success}
                note={
                  (data?.kpis?.totalOutstanding ?? 0) > 0
                    ? t("Across your children")
                    : t("Nothing outstanding")
                }
              />
              <Stat
                label={t("Unread")}
                value={data?.kpis?.unreadMessages ?? 0}
                tone={T.ink}
                note={t("Messages from the school")}
              />
            </View>
          </Card>
        </>
      )}

      <SectionTitle>{t("MORE")}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {/**
         * Translated here, at the words themselves, rather than by wrapping
         * `title` where it is drawn. `scripts/check-i18n.mjs` only sees a
         * literal written inside the `t(...)` call, so with the wrap at the
         * other end this whole list was invisible to it: five rows that were
         * translated by hand and never verified again, and a sixth could be
         * added with no Urdu at all and the check would still pass. The
         * paths stay bare literals because expo-router types `href` off
         * them.
         */}
        {(
          [
            ["/report", t("Result Card"), t("Marks, attendance and position")],
            ["/attendance", t("Attendance"), t("Every day marked this session")],
            ["/timetable", t("Timetable"), t("The week\u2019s lessons")],
            ["/ai", t("AI report"), t("Predictions and what to work on")],
            ["/profile", t("Profile"), t("Your details and password")],
          ] as const
        ).map(([href, title, note]) => (
          <Link key={href} href={href} asChild>
            <TouchableOpacity style={s.navRow} activeOpacity={0.7}>
              <View style={{ flex: 1 }}>
                <Text style={s.navTitle}>{title}</Text>
                <Text style={s.navNote}>{note}</Text>
              </View>
              <Text style={s.chev}>{"\u203A"}</Text>
            </TouchableOpacity>
          </Link>
        ))}
      </Card>

      <TouchableOpacity style={s.signOut} onPress={signOut} activeOpacity={0.7}>
        <Text style={s.signOutText}>{t("Sign out")}</Text>
      </TouchableOpacity>
    </Screen>
  );
}

const s = StyleSheet.create({
  childName: { fontSize: 19, fontWeight: "800", color: T.ink },
  childClass: { fontSize: 13, color: T.muted, marginTop: 2, marginBottom: 16 },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: T.ink },
  attRow: { flexDirection: "row", justifyContent: "space-between" },
  attCell: { alignItems: "center", flex: 1 },
  attValue: { fontSize: 22, fontWeight: "800" },
  attLabel: { fontSize: 10, fontWeight: "700", color: T.muted, marginTop: 2, letterSpacing: 0.5 },
  more: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: T.border },
  moreText: { color: T.forest, fontWeight: "700", fontSize: 13 },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: T.border,
  },
  navTitle: { fontSize: 15, fontWeight: "700", color: T.ink },
  navNote: { fontSize: 12, color: T.muted, marginTop: 2 },
  chev: { fontSize: 22, color: T.muted, marginLeft: 12 },
  signOut: { marginTop: 24, alignItems: "center", paddingVertical: 12 },
  signOutText: { color: T.danger, fontWeight: "700", fontSize: 14 },
});
