import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { T } from "../../src/theme";
import { Btn, Card, Empty, Screen } from "../../src/ui";
import { classKey } from "../../src/insight";

type Klass = {
  subjectId: string;
  subject: string;
  grade: string;
  section: string;
  students: Array<{ id: string; name: string; rollNo: string }>;
};

const TYPES = ["QUIZ", "TEST", "ASSIGNMENT", "PROJECT", "EXAM"] as const;

/**
 * Entering a set of marks.
 *
 * One assessment at a time — a title, what it was out of, and a score per
 * child — because that is how marks exist on paper before they exist here.
 * The percentage and the letter grade are the server's to work out, so this
 * screen never computes a grade it might disagree with the web portal about.
 */
export default function GradeEntry() {
  const [classes, setClasses] = useState<Klass[]>([]);
  const [picked, setPicked] = useState<Klass | null>(null);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]>("QUIZ");
  const [total, setTotal] = useState("20");
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    return api
      .myClasses()
      .then((c: Klass[]) => {
        setClasses(c ?? []);
        setPicked((p) => c?.find((x) => x.subjectId === p?.subjectId) ?? c?.[0] ?? null);
      })
      .catch((e) => setError(e?.message ?? "Could not load your classes."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const max = Number(total) || 0;
  const entered = picked?.students?.filter((st) => marks[st.id]?.trim() !== undefined && marks[st.id]?.trim() !== "") ?? [];
  const tooHigh = entered.filter((st) => Number(marks[st.id]) > max);
  const ready = Boolean(title.trim()) && max > 0 && entered.length > 0 && tooHigh.length === 0;

  const submit = async () => {
    if (!picked) return;
    setSaving(true);
    setNote(null);
    try {
      await api.submitGrades({
        subjectId: picked.subjectId,
        title: title.trim(),
        type,
        total: max,
        results: entered.map((st) => ({ studentId: st.id, obtained: Number(marks[st.id]) })),
      });
      setNote(`Saved. ${entered.length} ${entered.length === 1 ? "mark" : "marks"} recorded.`);
      setTitle("");
      setMarks({});
      await load();
    } catch (e: any) {
      setNote(e?.message ?? "Could not save these marks.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      title="Grade Entry"
      subtitle={picked ? `${picked.subject} · ${picked.grade} ${picked.section}` : undefined}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      {classes.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 14 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {classes.map((c) => {
            const on = picked != null && classKey(c) === classKey(picked);
            return (
              <TouchableOpacity
                key={classKey(c)}
                onPress={() => {
                  setPicked(c);
                  setMarks({});
                }}
                activeOpacity={0.85}
                style={[s.chip, on && { backgroundColor: T.forest, borderColor: T.forest }]}
              >
                <Text style={[s.chipText, on && { color: "#fff" }]}>
                  {c.grade} {c.section}
                </Text>
                <Text style={[s.chipSub, on && { color: T.lightMint }]}>{c.subject}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      <Card>
        <Text style={s.label}>WHAT WAS IT</Text>
        <TextInput
          style={s.input}
          value={title}
          onChangeText={setTitle}
          placeholder="Quiz 3"
          placeholderTextColor={T.muted}
          editable={!saving}
        />

        <Text style={s.label}>TYPE</Text>
        <View style={s.types}>
          {TYPES.map((t) => {
            const on = t === type;
            return (
              <TouchableOpacity
                key={t}
                onPress={() => setType(t)}
                activeOpacity={0.8}
                style={[s.type, on && { backgroundColor: T.forest, borderColor: T.forest }]}
              >
                <Text style={[s.typeText, on && { color: "#fff" }]}>{t[0] + t.slice(1).toLowerCase()}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={s.label}>OUT OF</Text>
        <TextInput
          style={[s.input, { width: 110 }]}
          value={total}
          onChangeText={setTotal}
          keyboardType="number-pad"
          editable={!saving}
        />
      </Card>

      {!picked?.students?.length ? (
        <Empty text="No students are in this class yet." />
      ) : (
        <>
          {picked.students.map((st) => {
            const value = marks[st.id] ?? "";
            const over = value !== "" && Number(value) > max;
            return (
              <Card key={st.id} style={{ paddingVertical: 12 }}>
                <View style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{st.name}</Text>
                    <Text style={s.roll}>Roll {st.rollNo}</Text>
                  </View>
                  <TextInput
                    style={[s.mark, over && { borderColor: T.danger, color: T.danger }]}
                    value={value}
                    onChangeText={(v) => setMarks((m) => ({ ...m, [st.id]: v.replace(/[^0-9.]/g, "") }))}
                    keyboardType="decimal-pad"
                    placeholder="—"
                    placeholderTextColor={T.muted}
                    editable={!saving}
                  />
                  <Text style={s.outOf}>/ {max || "?"}</Text>
                </View>
                {over ? (
                  <Text style={s.over}>That is more than the {max} this was out of.</Text>
                ) : null}
              </Card>
            );
          })}

          {note ? <Text style={s.note}>{note}</Text> : null}

          <Btn
            title={saving ? "Saving…" : `Submit ${entered.length} ${entered.length === 1 ? "mark" : "marks"}`}
            onPress={submit}
            disabled={!ready || saving}
          />
          {!ready && !saving ? (
            <Text style={s.hint}>
              {!title.trim()
                ? "Give the assessment a name first."
                : tooHigh.length
                  ? "One of the marks is above the total."
                  : "Enter at least one mark."}
            </Text>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  chip: {
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.card,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipText: { fontSize: 14, fontWeight: "700", color: T.ink },
  chipSub: { fontSize: 11, color: T.muted, marginTop: 1 },
  label: {
    fontSize: 11,
    fontWeight: "700",
    color: T.muted,
    letterSpacing: 0.6,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.paper,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: T.ink,
  },
  types: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  type: {
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 99,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  typeText: { fontSize: 12, fontWeight: "700", color: T.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  name: { fontSize: 15, fontWeight: "700", color: T.ink },
  roll: { fontSize: 12, color: T.muted, marginTop: 1 },
  mark: {
    borderWidth: 1.5,
    borderColor: T.border,
    borderRadius: 10,
    width: 72,
    paddingVertical: 10,
    textAlign: "center",
    fontSize: 17,
    fontWeight: "700",
    color: T.ink,
    backgroundColor: T.paper,
  },
  outOf: { fontSize: 14, color: T.muted, width: 46 },
  over: { fontSize: 12, color: T.danger, marginTop: 8 },
  note: { fontSize: 13, color: T.muted, textAlign: "center", marginBottom: 12, lineHeight: 19 },
  hint: { fontSize: 12, color: T.muted, textAlign: "center", marginTop: 10 },
});
