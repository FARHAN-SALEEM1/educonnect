import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { api } from "../api";
import { t, useLang } from "../i18n";
import { T } from "../theme";
import { Card, Empty, Pill, Screen } from "../ui";

type Notice = {
  id: string;
  title: string;
  body: string;
  category: string;
  isPinned: boolean;
  publishedAt: string;
};

/**
 * The notice categories as the database actually spells them. The user
 * manual calls one of them "Fee"; the records say FINANCE. Both are matched
 * rather than picking a side, so neither spelling falls through to grey.
 */
const categoryColour = (c: string) => {
  const k = String(c).toUpperCase();
  if (k === "FEE" || k === "FINANCE") return T.clay;
  if (k === "ACADEMIC") return T.forest;
  if (k === "EVENT") return T.blue;
  if (k === "URGENT") return T.danger;
  return T.muted;
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * The notice board, shared by both portals.
 *
 * The server already filters by audience, so whatever arrives here is meant
 * for this reader — there is no client-side filtering to get wrong.
 */
export const NoticesScreen = () => {
  useLang();
  const [rows, setRows] = useState<Notice[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return api
      .notices()
      .then((d: Notice[]) => setRows(Array.isArray(d) ? d : []))
      .catch((e) => setError(e?.message ?? t("Could not load the notice board.")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const pinned = (rows ?? []).filter((n) => n.isPinned);
  const rest = (rows ?? []).filter((n) => !n.isPinned);

  const card = (n: Notice) => (
    <Card key={n.id} style={n.isPinned ? { borderColor: T.gold, borderWidth: 2 } : undefined}>
      <View style={s.head}>
        <Text style={s.title}>{n.title}</Text>
        <Pill label={t(String(n.category).toUpperCase())} colour={categoryColour(n.category)} />
      </View>
      <Text style={s.when}>
        {n.isPinned ? t("Pinned \u00b7 ") : ""}
        {day(n.publishedAt)}
      </Text>
      <Text style={s.body}>{n.body}</Text>
    </Card>
  );

  return (
    <Screen title={t("Notice Board")} loading={loading} error={error} onRefresh={load}>
      {!rows?.length ? (
        /*
          Not "the school has not posted any notices", which this screen
          cannot know. A notice carries the roles it was sent to, and the
          API only ever hands over the ones meant for whoever is signed in.
          A teacher reading an empty board under the old wording would have
          told a parent the school had posted nothing, on a day it had.
        */
        <Empty text={t("Nothing on the board for you right now.")} />
      ) : (
        <>
          {pinned.map(card)}
          {rest.map(card)}
        </>
      )}
    </Screen>
  );
};

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  title: { fontSize: 16, fontWeight: "800", color: T.ink, flex: 1 },
  when: { fontSize: 11, color: T.muted, marginTop: 4 },
  body: { fontSize: 14, color: T.ink, marginTop: 10, lineHeight: 21 },
});
