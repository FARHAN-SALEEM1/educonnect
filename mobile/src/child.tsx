import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity } from "react-native";

import { api } from "./api";
import { T } from "./theme";

export type Child = {
  id: string;
  name: string;
  grade: string;
  section: string;
  rollNo: string;
  average?: number;
  attendance?: { rate: number; present: number; absent: number; late: number; total: number };
  duesOutstanding?: number;
};

type Ctx = {
  children: Child[];
  child: Child | null;
  setChildId: (id: string) => void;
  loading: boolean;
  error: string | null;
  reload: () => void;
};

const ChildContext = createContext<Ctx | null>(null);

/**
 * Which child the parent is looking at.
 *
 * A parent with three children at the school would otherwise have to pick one
 * again on every tab, and — worse — could read grades for one while the fees
 * tab still showed another's. One choice, shared by every screen.
 */
export const ChildProvider = ({ children: tree }: { children: React.ReactNode }) => {
  const [children, setChildren] = useState<Child[]>([]);
  const [id, setChildId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .myChildren()
      .then((rows: Child[]) => {
        if (!alive) return;
        setChildren(rows ?? []);
        setError(null);
        setChildId((current) =>
          current && rows?.some((r) => r.id === current) ? current : rows?.[0]?.id ?? null
        );
      })
      .catch((e) => alive && setError(e?.message ?? "Could not load your children."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [nonce]);

  const value = useMemo(
    () => ({
      children,
      child: children.find((c) => c.id === id) ?? null,
      setChildId,
      loading,
      error,
      reload: () => setNonce((n) => n + 1),
    }),
    [children, id, loading, error]
  );

  return <ChildContext.Provider value={value}>{tree}</ChildContext.Provider>;
};

export const useChild = () => {
  const ctx = useContext(ChildContext);
  if (!ctx) throw new Error("useChild must be used inside ChildProvider");
  return ctx;
};

/** Shown only when there is a choice to make — one child needs no chooser. */
export const ChildPicker = () => {
  const { children, child, setChildId } = useChild();
  if (children.length < 2) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginBottom: 14 }}
      contentContainerStyle={{ gap: 8 }}
    >
      {children.map((c) => {
        const on = c.id === child?.id;
        return (
          <TouchableOpacity
            key={c.id}
            onPress={() => setChildId(c.id)}
            activeOpacity={0.85}
            style={[s.chip, on && { backgroundColor: T.forest, borderColor: T.forest }]}
          >
            <Text style={[s.chipName, on && { color: "#fff" }]}>{c.name}</Text>
            <Text style={[s.chipClass, on && { color: T.lightMint }]}>
              {c.grade} {c.section}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
};

const s = StyleSheet.create({
  chip: {
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.card,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipName: { fontSize: 14, fontWeight: "700", color: T.ink },
  chipClass: { fontSize: 11, color: T.muted, marginTop: 1 },
});
