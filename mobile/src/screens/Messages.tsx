import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

import { api } from "../api";
import { useSession } from "../session";
import { t, tn, useLang } from "../i18n";
import { T } from "../theme";
import { Btn, Card, Empty, Screen } from "../ui";

type Message = {
  id: string;
  subject: string;
  body: string;
  isRead: boolean;
  createdAt: string;
  senderId: string;
  sender: { id: string; name: string; role: string };
  recipient: { id: string; name: string; role: string };
  replyCount?: number;
};

const when = (iso: string) => {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 60) return tn("{n}m ago", Math.max(mins, 1));
  if (mins < 60 * 24) return tn("{n}h ago", Math.round(mins / 60));
  if (mins < 60 * 24 * 7) return tn("{n}d ago", Math.round(mins / 1440));
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

/**
 * The inbox, shared by both portals.
 *
 * A message is opened in place rather than on its own screen: on a phone the
 * round trip to a detail page and back costs more than the few lines most of
 * these messages contain, and the reply belongs beside what it answers.
 */
export const MessagesScreen = () => {
  useLang();
  const { user } = useSession();
  const [rows, setRows] = useState<Message[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return api
      /*
       * `box` defaults to "inbox" on the server, which is only what was
       * received. This screen already draws both sides — a row the signed-in
       * user sent reads "To <name>" — and the reply below reloads this list,
       * so without "all" a reply was accepted, stored, and then vanished:
       * nothing on screen changed and it looked like the send had failed.
       * The web portal asks for "all" too.
       */
      .messages({ box: "all" })
      .then((d: Message[]) => setRows(Array.isArray(d) ? d : []))
      .catch((e) => setError(e?.message ?? t("Could not load your messages.")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = async (m: Message) => {
    const next = openId === m.id ? null : m.id;
    setOpenId(next);
    setDraft("");
    setNote(null);
    if (next && !m.isRead && m.senderId !== user?.id) {
      // Mark it read where the reader can see it happen, and locally too, so
      // the badge does not keep claiming an unread message that is open.
      await api.patch(`/messages/${m.id}/read`).catch(() => {});
      setRows((cur) => cur?.map((r) => (r.id === m.id ? { ...r, isRead: true } : r)) ?? cur);
    }
  };

  const reply = async (m: Message) => {
    if (!draft.trim()) return;
    setSending(true);
    try {
      await api.post(`/messages/${m.id}/reply`, { body: draft.trim() });
      setDraft("");
      setNote(t("Sent."));
      await load();
    } catch (e: any) {
      setNote(e?.message ?? t("Could not send that reply."));
    } finally {
      setSending(false);
    }
  };

  const unread = (rows ?? []).filter((m) => !m.isRead && m.senderId !== user?.id).length;

  return (
    <Screen
      title={t("Messages")}
      subtitle={unread ? tn("{n} unread", unread) : t("Nothing unread")}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      {!rows?.length ? (
        /*
          "the school" was written for the guardian's side of this screen,
          which both portals share. A teacher's post comes from the office
          and from parents alike, so the wording names neither.
        */
        <Empty text={t("No messages yet. Anything sent to you appears here.")} />
      ) : (
        rows.map((m) => {
          const mine = m.senderId === user?.id;
          const other = mine ? m.recipient : m.sender;
          const isOpen = openId === m.id;
          return (
            <TouchableOpacity key={m.id} activeOpacity={0.9} onPress={() => open(m)}>
              <Card style={!m.isRead && !mine ? { borderColor: T.mint, borderWidth: 2 } : undefined}>
                <View style={s.head}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.who}>
                      {mine ? `${t("To")} ${other?.name}` : other?.name}
                      {other?.role ? <Text style={s.role}>  {other.role.toLowerCase()}</Text> : null}
                    </Text>
                    <Text style={[s.subject, !m.isRead && !mine && { fontWeight: "800" }]} numberOfLines={isOpen ? undefined : 1}>
                      {m.subject}
                    </Text>
                  </View>
                  <Text style={s.when}>{when(m.createdAt)}</Text>
                </View>

                {isOpen ? (
                  <>
                    <Text style={s.body}>{m.body}</Text>
                    <View style={s.replyBox}>
                      <TextInput
                        style={s.input}
                        value={draft}
                        onChangeText={setDraft}
                        placeholder={t("Write a reply\u2026")}
                        placeholderTextColor={T.muted}
                        multiline
                        editable={!sending}
                      />
                      <Btn
                        title={sending ? t("Sending\u2026") : t("Send reply")}
                        onPress={() => reply(m)}
                        disabled={sending || !draft.trim()}
                      />
                      {note ? <Text style={s.note}>{note}</Text> : null}
                    </View>
                  </>
                ) : (
                  <Text style={s.preview} numberOfLines={2}>
                    {m.body}
                  </Text>
                )}
              </Card>
            </TouchableOpacity>
          );
        })
      )}
    </Screen>
  );
};

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  who: { fontSize: 13, fontWeight: "700", color: T.forest },
  role: { fontSize: 11, color: T.muted, fontWeight: "500" },
  subject: { fontSize: 15, color: T.ink, marginTop: 2, fontWeight: "600" },
  when: { fontSize: 11, color: T.muted },
  preview: { fontSize: 13, color: T.muted, marginTop: 8, lineHeight: 19 },
  body: { fontSize: 14, color: T.ink, marginTop: 12, lineHeight: 21 },
  replyBox: { marginTop: 16, gap: 10 },
  input: {
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.paper,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: T.ink,
    minHeight: 80,
    textAlignVertical: "top",
  },
  note: { fontSize: 12, color: T.muted, textAlign: "center" },
});
