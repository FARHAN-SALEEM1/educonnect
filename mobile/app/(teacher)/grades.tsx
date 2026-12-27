import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { savedMarksNote } from "../../src/marks";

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
  /**
   * Which exam term these marks belong to, by NAME — the server looks a
   * term up by name because a school names its own and may rename them,
   * and an id is refused.
   *
   * Empty means no term, and that is not nothing: a mark filed against no
   * term appears on the full-year result card and on no term card, ever.
   * The web portal sends this and the app did not, so every mark a teacher
   * entered from a phone was invisible to the term pickers on both cards.
   */
  const [term, setTerm] = useState("");
  const [terms, setTerms] = useState<string[]>([]);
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

  /**
   * The school's own term names, in its own order. A school that has not
   * set any gets no picker and still records marks, exactly as the web
   * portal behaves — and a failure here is silent for the same reason:
   * losing the term is better than refusing the marks.
   */
  useEffect(() => {
    let cancelled = false;
    api
      .currentSession()
      .then((r: any) => {
        const id = r?.current?.id ?? r?.session?.id;
        return id ? api.sessionTerms(id) : null;
      })
      .then((r: any) => {
        if (cancelled || !r) return;
        setTerms(
          (r.terms ?? [])
            .slice()
            .sort((a: any, b: any) => (a.sequence ?? 0) - (b.sequence ?? 0))
            .map((t: any) => t.name)
            .filter(Boolean)
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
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
      const res: any = await api.submitGrades({
        subjectId: picked.subjectId,
        title: title.trim(),
        type,
        ...(term && { term }),
        total: max,
        results: entered.map((st) => ({ studentId: st.id, obtained: Number(marks[st.id]) })),
      });
      setNote(savedMarksNote(Number(res?.recorded ?? entered.length), Number(res?.updated ?? 0)));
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

        {terms.length ? (
          <>
            <Text style={s.label}>WHICH TERM</Text>
            <View style={s.types}>
              {[{ value: "", label: "No term" }, ...terms.map((x) => ({ value: x, label: x }))].map(
                (x) => {
                  const on = x.value === term;
                  return (
                    <TouchableOpacity
                      key={x.value || "none"}
                      onPress={() => setTerm(x.value)}
                      activeOpacity={0.8}
                      style={[s.type, on && { backgroundColor: T.forest, borderColor: T.forest }]}
                    >
                      <Text style={[s.typeText, on && { color: "#fff" }]}>{x.label}</Text>
                    </TouchableOpacity>
                  );
                }
              )}
            </View>
            {/* Said out loud rather than left to be discovered on a result
                card months later, when the mark is hard to find again. */}
            {!term ? (
              <Text style={s.termNote}>
                These marks will count towards the year, but will not appear on any
                term&apos;s result card.
              </Text>
            ) : null}
          </>
        ) : null}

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
  termNote: { fontSize: 12, color: T.muted, marginTop: 8, lineHeight: 17 },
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
