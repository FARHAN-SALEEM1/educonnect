import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { T } from "../../src/theme";
import { Card, Empty, Pill, Screen, SectionTitle, Stat } from "../../src/ui";

type Student = {
  id: string;
  name: string;
  rollNo?: string | null;
  code?: string | null;
  score?: number | null;
  previousScore?: number | null;
  letterGrade?: string | null;
  attendanceRate?: number | null;
};

type Klass = {
  subjectId: string;
  subject: string;
  color?: string | null;
  grade: string;
  section: string;
  label: string;
  studentCount: number;
  average?: number | null;
  attendanceRate?: number | null;
  assessmentCount: number;
  students: Student[];
};

/**
 * The rosters behind the Classes tab, which the web portal's Classes tab
 * shows alongside the class list.
 *
 * The roster is folded away behind each class rather than listed flat: a
 * teacher with five classes of thirty would otherwise open this screen onto
 * a hundred and fifty names and have to scroll past four classes to reach
 * the one they are standing in front of.
 */
export default function TeacherRoster() {
  const [classes, setClasses] = useState<Klass[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return api
      .myClasses()
      .then((d: Klass[]) => setClasses(d ?? []))
      .catch((e) => setError(e?.message ?? "Could not load your classes."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const totalStudents = classes.reduce((n, c) => n + (c.studentCount ?? 0), 0);

  return (
    <Screen
      title="Class rosters"
      subtitle={
        classes.length
          ? `${classes.length} ${classes.length === 1 ? "class" : "classes"} \u00b7 ${totalStudents} students`
          : undefined
      }
      loading={loading}
      error={error}
      onRefresh={load}
    >
      {classes.length === 0 ? (
        <Empty text="No classes are assigned to you yet. The school office assigns subjects to teachers." />
      ) : (
        classes.map((c) => {
          const isOpen = open === c.subjectId + c.label;
          const key = c.subjectId + c.label;
          const avg = c.average ?? null;
          const att = c.attendanceRate ?? null;
          return (
            <Card key={key}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setOpen(isOpen ? null : key)}
              >
                <View style={s.head}>
                  <View style={[s.chip, { backgroundColor: `${c.color ?? T.forest}18` }]}>
                    <Text style={[s.chipText, { color: c.color ?? T.forest }]}>{c.label}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.subject}>{c.subject}</Text>
                    <Text style={s.note}>
                      {c.grade} {c.section} {"\u00b7"} {c.studentCount}{" "}
                      {c.studentCount === 1 ? "student" : "students"}
                    </Text>
                  </View>
                  <Text style={s.chev}>{isOpen ? "\u2304" : "\u203A"}</Text>
                </View>

                <View style={s.statRow}>
                  <Stat
                    label="Average"
                    value={avg == null ? "\u2014" : `${Math.round(avg)}%`}
                    tone={T.forest}
                    note={c.assessmentCount ? `${c.assessmentCount} assessments` : "Nothing marked yet"}
                  />
                  <Stat
                    label="Attendance"
                    value={att == null ? "\u2014" : `${Math.round(att)}%`}
                    tone={(att ?? 0) >= 85 ? T.success : T.warning}
                    note="Class average"
                  />
                </View>
              </TouchableOpacity>

              {isOpen ? (
                <View style={s.roster}>
                  <SectionTitle>ROSTER</SectionTitle>
                  {c.students.length === 0 ? (
                    <Text style={s.note}>No students are enrolled in this class.</Text>
                  ) : (
                    c.students.map((st) => (
                      <View key={st.id} style={s.studentRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.studentName}>{st.name}</Text>
                          <Text style={s.note}>
                            Roll {st.rollNo ?? "\u2014"}
                            {st.attendanceRate != null
                              ? `  \u00b7  ${Math.round(st.attendanceRate)}% attendance`
                              : ""}
                          </Text>
                        </View>
                        {st.letterGrade ? (
                          <Pill
                            label={st.letterGrade}
                            colour={(st.score ?? 0) >= 50 ? T.success : T.danger}
                          />
                        ) : null}
                        <Text style={s.score}>
                          {st.score == null ? "\u2014" : `${Math.round(st.score)}%`}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  chip: { width: 46, height: 46, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  chipText: { fontSize: 14, fontWeight: "800" },
  subject: { fontSize: 16, fontWeight: "800", color: T.ink },
  note: { fontSize: 12, color: T.muted, marginTop: 2 },
  chev: { fontSize: 20, color: T.muted, paddingHorizontal: 4 },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  roster: { marginTop: 6, borderTopWidth: 1, borderTopColor: T.border },
  studentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: T.border,
  },
  studentName: { fontSize: 14, fontWeight: "700", color: T.ink },
  score: { fontSize: 15, fontWeight: "800", color: T.ink, minWidth: 46, textAlign: "right" },
});
