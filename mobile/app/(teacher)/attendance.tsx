import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api } from "../../src/api";
import { T, statusColour } from "../../src/theme";
import { Btn, Card, Empty, Screen } from "../../src/ui";
import { classKey } from "../../src/insight";

type Klass = { subjectId: string; subject: string; grade: string; section: string; label: string };
type Row = { id: string; name: string; rollNo: string; status: string | null };

const STATUSES = ["PRESENT", "ABSENT", "LATE", "LEAVE"] as const;
const SHORT: Record<string, string> = { PRESENT: "P", ABSENT: "A", LATE: "L", LEAVE: "Lv" };

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Taking the register — the reason a teacher opens this app at all.
 *
 * Everything is one tap: the class, then P/A/L/Leave per child, then submit.
 * "Mark all present" goes first because on most days most of the class is,
 * and the teacher only has to correct the few who are not.
 */
export default function Attendance() {
  const [classes, setClasses] = useState<Klass[]>([]);
  const [picked, setPicked] = useState<Klass | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [alreadyMarked, setAlreadyMarked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .myClasses()
      .then((c: Klass[]) => {
        setClasses(c ?? []);
        setPicked((p) => p ?? c?.[0] ?? null);
      })
      .catch((e) => setError(e?.message ?? "Could not load your classes."))
      .finally(() => setLoading(false));
  }, []);

  const loadRegister = useCallback(() => {
    if (!picked) return Promise.resolve();
    setNote(null);
    setError(null);
    return api
      .register(picked.grade, picked.section, today())
      .then((d: { students: Row[]; alreadyMarked: boolean }) => {
        setRows(d?.students ?? []);
        setAlreadyMarked(Boolean(d?.alreadyMarked));
      })
      .catch((e) => setError(e?.message ?? "Could not load the register."));
  }, [picked?.grade, picked?.section]);

  useEffect(() => {
    loadRegister();
  }, [loadRegister]);

  const set = (id: string, status: string) =>
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, status } : r)));

  const allPresent = () =>
    setRows((cur) => cur.map((r) => ({ ...r, status: r.status ?? "PRESENT" })));

  const unmarked = rows.filter((r) => !r.status).length;

  const submit = async () => {
    setSaving(true);
    setNote(null);
    try {
      const result = await api.markAttendance(
        today(),
        rows
          .filter((r) => r.status)
          .map((r) => ({ studentId: r.id, status: r.status }))
      );

      /**
       * What reached the guardians, said rather than assumed.
       *
       * "Register submitted." was the whole of it, so marking three children
       * absent and reaching nobody looked exactly like marking three children
       * absent and reaching everybody. A teacher standing in front of the
       * class is the one person who can still do something about it — ring
       * the house at break — and only if they are told.
       *
       * Composed here rather than taken from the server's own sentence: this
       * screen speaks in its own voice ("Register submitted.", not
       * "Attendance saved for 30 students"), and the counts travel in the
       * payload precisely so a client can phrase them itself.
       */
      const told: number = result?.guardiansNotified ?? 0;
      const unreached: number = result?.guardiansUnreached ?? 0;
      const guardians = (n: number) => `${n} guardian${n === 1 ? "" : "s"}`;

      const guardianNote =
        told && unreached
          ? ` ${guardians(told)} told, ${unreached} could not be reached.`
          : told
            ? ` ${guardians(told)} told about today's absences.`
            : unreached
              ? " No guardian could be reached about today's absences."
              : "";

      setNote(
        (alreadyMarked
          ? "Register updated. The earlier marks for today were replaced."
          : "Register submitted.") + guardianNote
      );
      setAlreadyMarked(true);
      await loadRegister();
    } catch (e: any) {
      setNote(e?.message ?? "Could not submit the register.");
    } finally {
      setSaving(false);
    }
  };

  const stamp = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <Screen
      title="Attendance"
      subtitle={stamp}
      loading={loading}
      error={error}
      onRefresh={loadRegister}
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
                onPress={() => setPicked(c)}
                activeOpacity={0.85}
                style={[s.chip, on && { backgroundColor: T.forest, borderColor: T.forest }]}
              >
                <Text style={[s.chipText, on && { color: "#fff" }]}>
                  {c.grade} {c.section}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {alreadyMarked ? (
        <Card style={{ backgroundColor: `${T.success}10`, borderColor: `${T.success}44` }}>
          <Text style={{ color: T.success, fontWeight: "600", fontSize: 13 }}>
            Today's register is already taken. Changing it replaces what is there — it does
            not add a second record.
          </Text>
        </Card>
      ) : null}

      {!rows.length ? (
        <Empty text="No students are in this class yet." />
      ) : (
        <>
          <View style={s.toolbar}>
            <Text style={s.counter}>
              {rows.length - unmarked} of {rows.length} marked
            </Text>
            <TouchableOpacity onPress={allPresent} activeOpacity={0.7}>
              <Text style={s.allPresent}>Mark all present</Text>
            </TouchableOpacity>
          </View>

          {rows.map((r) => (
            <Card key={r.id} style={{ paddingVertical: 12 }}>
              <Text style={s.name}>{r.name}</Text>
              <Text style={s.roll}>Roll {r.rollNo}</Text>
              <View style={s.toggles}>
                {STATUSES.map((st) => {
                  const on = r.status === st;
                  const colour = statusColour(st);
                  return (
                    <TouchableOpacity
                      key={st}
                      onPress={() => set(r.id, st)}
                      activeOpacity={0.8}
                      style={[
                        s.toggle,
                        { borderColor: on ? colour : T.border },
                        on && { backgroundColor: colour },
                      ]}
                    >
                      <Text style={[s.toggleText, { color: on ? "#fff" : T.muted }]}>
                        {SHORT[st]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Card>
          ))}

          {note ? <Text style={s.note}>{note}</Text> : null}

          <Btn
            title={saving ? "Submitting…" : `Submit attendance (${rows.length - unmarked})`}
            onPress={submit}
            disabled={saving || rows.length - unmarked === 0}
          />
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
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  counter: { fontSize: 13, color: T.muted, fontWeight: "600" },
  allPresent: { fontSize: 13, color: T.forest, fontWeight: "700" },
  name: { fontSize: 15, fontWeight: "700", color: T.ink },
  roll: { fontSize: 12, color: T.muted, marginTop: 1 },
  toggles: { flexDirection: "row", gap: 8, marginTop: 12 },
  toggle: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: "center",
  },
  toggleText: { fontWeight: "800", fontSize: 14 },
  note: { fontSize: 13, color: T.muted, textAlign: "center", marginBottom: 12, lineHeight: 19 },
});
