import { Link, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { useSession } from "../../src/session";
import { T } from "../../src/theme";
import { Card, Empty, Screen, SectionTitle, Stat } from "../../src/ui";
import { classKey } from "../../src/insight";

type Klass = {
  subjectId: string;
  subject: string;
  color: string;
  grade: string;
  section: string;
  label: string;
  studentCount: number;
  average: number;
  attendanceRate: number;
  assessmentCount: number;
};

type Dash = {
  teacher: { name: string; institute: { name: string } };
  kpis: {
    subjects: number;
    classes: number;
    students: number;
    attendanceMarkedToday: number;
    attendancePendingToday: number;
    unreadMessages: number;
    classAverage: number;
  };
};

export default function MyClasses() {
  const { user, signOut } = useSession();
  const [classes, setClasses] = useState<Klass[] | null>(null);
  const [dash, setDash] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return Promise.all([api.myClasses(), api.teacherDashboard()])
      .then(([c, d]) => {
        setClasses(c ?? []);
        setDash(d);
      })
      .catch((e) => setError(e?.message ?? "Could not load your classes."))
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

  const pending = dash?.kpis?.attendancePendingToday ?? 0;

  return (
    <Screen
      title="My Classes"
      subtitle={dash?.teacher?.institute?.name ?? user?.email}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <Card>
        <View style={s.statRow}>
          <Stat label="Students" value={dash?.kpis?.students ?? 0} tone={T.forest} />
          <Stat
            label="Class average"
            value={`${Math.round(dash?.kpis?.classAverage ?? 0)}%`}
            tone={T.ink}
          />
        </View>
      </Card>

      {/**
       * The one thing a teacher needs to know on opening this app in the
       * morning, said plainly rather than buried in a figure.
       *
       * `attendancePendingToday` counts *students* with no mark today, not
       * classes — the name reads either way, and this card said "classes"
       * until a teacher with one class of three was told she had three
       * registers to take.
       */}
      {pending > 0 ? (
        <Card style={{ backgroundColor: `${T.warning}12`, borderColor: `${T.warning}55` }}>
          <Text style={s.alert}>
            {pending} {pending === 1 ? "student has" : "students have"} no attendance marked today.
          </Text>
        </Card>
      ) : (
        <Card style={{ backgroundColor: `${T.success}10`, borderColor: `${T.success}44` }}>
          <Text style={[s.alert, { color: T.success }]}>
            Today's registers are all taken.
          </Text>
        </Card>
      )}

      <SectionTitle>CLASSES YOU TEACH</SectionTitle>

      {!classes?.length ? (
        <Empty text="You have not been allocated any classes yet. The school office assigns them." />
      ) : (
        classes.map((c) => (
          <TouchableOpacity
            key={classKey(c)}
            activeOpacity={0.9}
            onPress={() => router.push("/roster")}
          >
            <Card>
              <View style={s.head}>
                <View style={[s.dot, { backgroundColor: c.color || T.forest }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>
                    {c.grade} {c.section}
                  </Text>
                  <Text style={s.sub}>{c.subject}</Text>
                </View>
                <Text style={s.count}>{c.studentCount}</Text>
              </View>
              <View style={s.metrics}>
                <View style={s.metric}>
                  <Text style={s.metricValue}>{Math.round(c.average ?? 0)}%</Text>
                  <Text style={s.metricLabel}>AVERAGE</Text>
                </View>
                <View style={s.metric}>
                  <Text
                    style={[
                      s.metricValue,
                      { color: (c.attendanceRate ?? 0) >= 85 ? T.success : T.warning },
                    ]}
                  >
                    {Math.round(c.attendanceRate ?? 0)}%
                  </Text>
                  <Text style={s.metricLabel}>ATTENDANCE</Text>
                </View>
                <View style={s.metric}>
                  <Text style={s.metricValue}>{c.assessmentCount ?? 0}</Text>
                  <Text style={s.metricLabel}>ASSESSMENTS</Text>
                </View>
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      <SectionTitle>MORE</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {(
          [
            ["/roster", "Class rosters", "Every student you teach, by class"],
            ["/profile", "Profile", "Your details and password"],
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
        <Text style={s.signOutText}>Sign out</Text>
      </TouchableOpacity>
    </Screen>
  );
}

const s = StyleSheet.create({
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  alert: { fontSize: 14, fontWeight: "600", color: T.warning, lineHeight: 20 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  title: { fontSize: 17, fontWeight: "800", color: T.ink },
  sub: { fontSize: 13, color: T.muted, marginTop: 1 },
  count: { fontSize: 20, fontWeight: "800", color: T.forest },
  metrics: {
    flexDirection: "row",
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: T.border,
  },
  metric: { flex: 1 },
  metricValue: { fontSize: 16, fontWeight: "800", color: T.ink },
  metricLabel: { fontSize: 10, fontWeight: "700", color: T.muted, letterSpacing: 0.5, marginTop: 1 },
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
