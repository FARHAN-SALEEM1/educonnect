import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { ChildPicker, useChild } from "../../src/child";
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
    attendance: { rate: number; present: number; absent: number; late: number; total: number };
    fees: { outstanding?: number; pending?: number };
    insights: Array<{ riskLevel?: string; aiScore?: number; predictedGpa?: number }>;
  }>;
};

export default function ParentDashboard() {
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
      .catch((e) => setError(e?.message ?? "Could not load the dashboard."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const row = data?.children.find((c) => c.id === child?.id) ?? data?.children[0];
  const insight = row?.insights?.[0];
  const risk = String(insight?.riskLevel ?? "").toUpperCase();
  const riskColour = risk === "HIGH" ? T.danger : risk === "MEDIUM" ? T.warning : T.success;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <Screen
      title={`${greeting}, ${String(user?.name ?? "").split(" ")[0]}.`}
      subtitle={data?.parent?.institute?.name}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <ChildPicker />

      {!row ? (
        <Empty text="No children are linked to your account yet. Ask the school office to link them." />
      ) : (
        <>
          <Card>
            <Text style={s.childName}>{row.name}</Text>
            <Text style={s.childClass}>
              {row.grade} {row.section} · Roll {row.rollNo}
            </Text>
            <View style={s.statRow}>
              <Stat label="Average" value={`${Math.round(row.average ?? 0)}%`} tone={T.forest} note="Across all subjects" />
              <Stat
                label="Attendance"
                value={`${Math.round(row.attendance?.rate ?? 0)}%`}
                tone={(row.attendance?.rate ?? 0) >= 85 ? T.success : T.warning}
                note={`${row.attendance?.present ?? 0} of ${row.attendance?.total ?? 0} days`}
              />
            </View>
          </Card>

          {insight ? (
            <Card>
              <View style={s.cardHead}>
                <Text style={s.cardTitle}>AI insight</Text>
                {risk ? <Pill label={`${risk} RISK`} colour={riskColour} /> : null}
              </View>
              <View style={s.statRow}>
                <Stat label="AI Score" value={Math.round(insight.aiScore ?? 0)} tone={T.forest} note="Out of 100" />
                {insight.predictedGpa != null ? (
                  <Stat label="Predicted GPA" value={Number(insight.predictedGpa).toFixed(2)} tone={T.ink} />
                ) : null}
              </View>
            </Card>
          ) : null}

          <SectionTitle>ATTENDANCE THIS SESSION</SectionTitle>
          <Card>
            <View style={s.attRow}>
              {(["present", "absent", "late", "leave"] as const).map((k) => (
                <View key={k} style={s.attCell}>
                  <Text style={[s.attValue, { color: statusColour(k) }]}>
                    {(row.attendance as never as Record<string, number>)?.[k] ?? 0}
                  </Text>
                  <Text style={s.attLabel}>{k.toUpperCase()}</Text>
                </View>
              ))}
            </View>
          </Card>

          <SectionTitle>SCHOOL AT A GLANCE</SectionTitle>
          <Card>
            <View style={s.statRow}>
              <Stat
                label="Fees due"
                value={rupees(data?.kpis?.totalOutstanding)}
                tone={(data?.kpis?.totalOutstanding ?? 0) > 0 ? T.clay : T.success}
                note={(data?.kpis?.totalOutstanding ?? 0) > 0 ? "Across your children" : "Nothing outstanding"}
              />
              <Stat
                label="Unread"
                value={data?.kpis?.unreadMessages ?? 0}
                tone={T.ink}
                note="Messages from the school"
              />
            </View>
          </Card>
        </>
      )}

      <TouchableOpacity style={s.signOut} onPress={signOut} activeOpacity={0.7}>
        <Text style={s.signOutText}>Sign out</Text>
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
  signOut: { marginTop: 24, alignItems: "center", paddingVertical: 12 },
  signOutText: { color: T.danger, fontWeight: "700", fontSize: 14 },
});
