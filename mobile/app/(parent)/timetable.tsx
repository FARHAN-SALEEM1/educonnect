import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { api } from "../../src/api";
import { useChild } from "../../src/child";
import { t, tn, useLang } from "../../src/i18n";
import { T } from "../../src/theme";
import { Card, Empty, Screen, SectionTitle } from "../../src/ui";

type Period = {
  id: string;
  period: number;
  subject: string;
  color?: string | null;
  teacher?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  room?: string | null;
};
type Day = { dayOfWeek: number; day: string; periods: Period[] };

/**
 * The week's lessons.
 *
 * A parent is given their own children's classes and nothing else — the
 * server pins that from the session, so this screen sends no filter and
 * cannot be made to ask for another class.
 */
/**
 * The room is printed exactly as the school typed it.
 *
 * It is a free-text field: this database holds "Room 6A", "8-A", "36" and
 * "R-101" side by side. Prefixing the word turned the first into "Room Room
 * 6A" and the third into "Room 36". The web portal has always printed the
 * value as written, and now so does this.
 */
export default function ParentTimetable() {
  useLang();
  const { children } = useChild();
  const [days, setDays] = useState<Day[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return api
      .timetable()
      .then((d: { days?: Day[] }) => setDays(d?.days ?? []))
      .catch((e) => setError(e?.message ?? t("Could not load the timetable.")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const today = new Date().getDay() || 7; // JS Sunday is 0; the API counts it 7.

  return (
    <Screen
      title={t("Timetable")}
      subtitle={
        children.length > 1
          ? t("Every class your children sit in")
          : children[0]
            ? `${children[0].grade} ${children[0].section}`
            : undefined
      }
      loading={loading}
      error={error}
      onRefresh={load}
    >
      {days.length === 0 ? (
        <Empty text={t("No timetable has been published for your children\u2019s classes yet.")} />
      ) : (
        days.map((d) => (
          <View key={d.dayOfWeek}>
            <SectionTitle>
              {t(d.day).toUpperCase()}
              {d.dayOfWeek === today ? `  \u00b7  ${t("TODAY")}` : ""}
            </SectionTitle>
            <Card style={{ paddingVertical: 4 }}>
              {d.periods.map((p) => (
                <View key={p.id} style={s.row}>
                  <View style={[s.bar, { backgroundColor: p.color ?? T.forest }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.subject}>{p.subject}</Text>
                    <Text style={s.note}>
                      {[p.teacher, p.room].filter(Boolean).join("  \u00b7  ") ||
                        t("No teacher assigned")}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={s.time}>
                      {p.startTime && p.endTime
                        ? `${p.startTime}\u2013${p.endTime}`
                        : tn("Period {n}", p.period)}
                    </Text>
                    {p.startTime && p.endTime ? (
                      <Text style={s.note}>{tn("Period {n}", p.period)}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ))
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: T.border,
  },
  bar: { width: 4, height: 38, borderRadius: 2 },
  subject: { fontSize: 14, fontWeight: "700", color: T.ink },
  note: { fontSize: 11, color: T.muted, marginTop: 2 },
  time: { fontSize: 13, fontWeight: "700", color: T.ink },
});
