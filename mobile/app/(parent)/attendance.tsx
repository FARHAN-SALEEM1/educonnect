import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { api } from "../../src/api";
import { ChildPicker, useChild } from "../../src/child";
import { t, useLang } from "../../src/i18n";
import { T, statusColour } from "../../src/theme";
import { Card, Empty, Pill, Screen, SectionTitle, Stat } from "../../src/ui";

type Day = { date: string; present: number; absent: number; late: number; leave: number };
type Summary = {
  present: number;
  absent: number;
  late: number;
  leave: number;
  total: number;
  rate: number;
  trend: Day[];
};

/**
 * One child's attendance, day by day.
 *
 * The dashboard shows the session's totals; this is the register behind them,
 * because "88%" does not tell a parent which mornings were missed. The server
 * scopes the query to this parent's own children, so the id in the query
 * string cannot widen what comes back.
 */
const DAY_STATUS = (d: Day) =>
  d.absent > 0 ? "absent" : d.late > 0 ? "late" : d.leave > 0 ? "leave" : "present";

const prettyDate = (iso: string) => {
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export default function ParentAttendance() {
  useLang();
  const { child } = useChild();
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!child?.id) {
      setLoading(false);
      return Promise.resolve();
    }
    setError(null);
    setLoading(true);
    return api
      .attendanceSummary({ studentId: child.id })
      .then(setData)
      .catch((e) => setError(e?.message ?? t("Could not load attendance.")))
      .finally(() => setLoading(false));
  }, [child?.id]);

  useEffect(() => {
    load();
  }, [load]);

  // Newest first: a parent opens this to check today, not the first week of term.
  const days = [...(data?.trend ?? [])].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <Screen
      title={t("Attendance")}
      subtitle={child?.name}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <ChildPicker />

      {!child ? (
        <Empty text={t("No children are linked to your account yet.")} />
      ) : (
        <>
          <Card>
            <View style={s.statRow}>
              <Stat
                label={t("Rate")}
                value={`${Math.round(data?.rate ?? 0)}%`}
                tone={(data?.rate ?? 0) >= 85 ? T.success : T.warning}
                note={t("A late arrival still counts as attended")}
              />
              <Stat
                label={t("Days marked")}
                value={data?.total ?? 0}
                tone={T.ink}
                note={t("This session")}
              />
            </View>
          </Card>

          <Card>
            <View style={s.row}>
              {(["present", "absent", "late", "leave"] as const).map((k) => (
                <View key={k} style={s.cell}>
                  <Text style={[s.value, { color: statusColour(k) }]}>{data?.[k] ?? 0}</Text>
                  <Text style={s.label}>{t(k).toUpperCase()}</Text>
                </View>
              ))}
            </View>
          </Card>

          <SectionTitle>{t("EVERY DAY MARKED")}</SectionTitle>
          {days.length === 0 ? (
            <Empty text={t("No attendance has been marked for this child yet.")} />
          ) : (
            <Card style={{ paddingVertical: 4 }}>
              {days.map((d) => {
                const status = DAY_STATUS(d);
                return (
                  <View key={d.date} style={s.dayRow}>
                    <Text style={s.dayText}>{prettyDate(d.date)}</Text>
                    <Pill label={t(status).toUpperCase()} colour={statusColour(status)} />
                  </View>
                );
              })}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  cell: { alignItems: "center", flex: 1 },
  value: { fontSize: 22, fontWeight: "800" },
  label: { fontSize: 10, fontWeight: "700", color: T.muted, marginTop: 2, letterSpacing: 0.5 },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: T.border,
  },
  dayText: { fontSize: 14, color: T.ink, fontWeight: "600" },
});
