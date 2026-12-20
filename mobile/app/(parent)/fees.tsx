import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { api } from "../../src/api";
import { ChildPicker, useChild } from "../../src/child";
import { t, tn, useLang } from "../../src/i18n";
import { T, rupees } from "../../src/theme";
import { Card, Empty, Pill, Screen, Stat } from "../../src/ui";

type Invoice = {
  id: string;
  title: string;
  period: string;
  amount: number;
  discount: number;
  lateFee: number;
  paidAmount: number;
  dueDate: string;
  paidAt: string | null;
  status: "PENDING" | "PAID" | "PARTIAL" | "OVERDUE" | string;
  method?: string | null;
};

const statusColour = (s: string) =>
  s === "PAID" ? T.success : s === "OVERDUE" ? T.danger : s === "PARTIAL" ? T.warning : T.clay;

/**
 * A date the school wrote down, or a moment that happened.
 *
 * A due date is a date and nothing more: the API stores 10 December as
 * midnight UTC on the 10th. Read in any timezone behind UTC that lands on
 * the 9th, so a guardian was shown a deadline a day earlier than the one
 * the office set, and a day earlier than the web portal printed. `atUtc`
 * reads it back as the day it was written. A payment's `paidAt` is a real
 * instant and belongs in the reader's own timezone, so it stays the default.
 */
const day = (iso: string, atUtc = false) =>
  new Date(iso).toLocaleDateString("en-GB", {
    ...(atUtc && { timeZone: "UTC" }),
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function Fees() {
  useLang();
  const { child } = useChild();
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!child) {
      setLoading(false);
      return Promise.resolve();
    }
    setError(null);
    return api
      .fees({ studentId: child.id })
      .then((d: Invoice[] | { items?: Invoice[] }) =>
        setRows(Array.isArray(d) ? d : (d?.items ?? []))
      )
      .catch((e) => setError(e?.message ?? t("Could not load the fee challans.")))
      .finally(() => setLoading(false));
  }, [child?.id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const due = (rows ?? [])
    .filter((r) => r.status !== "PAID")
    .reduce((n, r) => n + (r.amount - r.discount + r.lateFee - (r.paidAmount ?? 0)), 0);
  const paid = (rows ?? []).reduce((n, r) => n + (r.paidAmount ?? 0), 0);

  return (
    <Screen
      title={t("Fees")}
      subtitle={child ? `${child.name} · ${child.grade} ${child.section}` : undefined}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <ChildPicker />

      <Card>
        <View style={s.statRow}>
          <Stat
            label={t("Still due")}
            value={rupees(due)}
            tone={due > 0 ? T.clay : T.success}
            note={due > 0 ? t("Payable at the school office") : t("Nothing outstanding")}
          />
          <Stat label={t("Paid this year")} value={rupees(paid)} tone={T.forest} />
        </View>
      </Card>

      {/**
       * There is no "pay now" button here on purpose: the platform does not
       * take fee payments yet, and a button that only opened a dead end would
       * be worse than saying where to pay.
       */}

      {!rows?.length ? (
        <Empty text={t("No fee challans have been issued yet.")} />
      ) : (
        rows.map((r) => {
          const owed = r.amount - r.discount + r.lateFee - (r.paidAmount ?? 0);
          return (
            <Card key={r.id}>
              <View style={s.head}>
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>{r.title || r.period}</Text>
                  <Text style={s.sub}>
                    {r.status === "PAID" && r.paidAt
                      ? `${t("Paid")} ${day(r.paidAt)}${r.method ? ` · ${r.method}` : ""}`
                      : `${t("Due")} ${day(r.dueDate, true)}`}
                  </Text>
                </View>
                <Pill label={r.status} colour={statusColour(r.status)} />
              </View>

              <View style={s.amounts}>
                <Text style={s.amount}>{rupees(r.amount - r.discount + r.lateFee)}</Text>
                {owed > 0 && (r.paidAmount ?? 0) > 0 ? (
                  <Text style={s.partial}>{tn("{n} still due", rupees(owed))}</Text>
                ) : null}
                {r.lateFee > 0 ? <Text style={s.late}>{tn("includes {n} late fee", rupees(r.lateFee))}</Text> : null}
              </View>
            </Card>
          );
        })
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  head: { flexDirection: "row", alignItems: "flex-start", marginBottom: 10 },
  title: { fontSize: 16, fontWeight: "800", color: T.ink },
  sub: { fontSize: 12, color: T.muted, marginTop: 2 },
  amounts: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 10 },
  amount: { fontSize: 20, fontWeight: "800", color: T.ink },
  partial: { fontSize: 13, color: T.clay, fontWeight: "600" },
  late: { fontSize: 12, color: T.warning },
});
