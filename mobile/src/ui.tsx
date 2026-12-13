import React from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { T } from "./theme";

/** The small pieces every screen is built from. Nothing here knows the API. */

export const Card = ({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) => <View style={[s.card, style]}>{children}</View>;

export const Stat = ({
  label,
  value,
  tone = T.ink,
  note,
}: {
  label: string;
  value: string | number;
  tone?: string;
  note?: string;
}) => (
  <View style={s.stat}>
    <Text style={s.statLabel}>{label.toUpperCase()}</Text>
    <Text style={[s.statValue, { color: tone }]}>{value}</Text>
    {note ? <Text style={s.statNote}>{note}</Text> : null}
  </View>
);

export const Pill = ({ label, colour }: { label: string; colour: string }) => (
  <View style={[s.pill, { backgroundColor: `${colour}1A` }]}>
    <Text style={[s.pillText, { color: colour }]}>{label}</Text>
  </View>
);

export const Btn = ({
  title,
  onPress,
  tone = T.forest,
  disabled,
  outline,
}: {
  title: string;
  onPress: () => void;
  tone?: string;
  disabled?: boolean;
  outline?: boolean;
}) => (
  <TouchableOpacity
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.85}
    style={[
      s.btn,
      outline
        ? { backgroundColor: "transparent", borderWidth: 1, borderColor: tone }
        : { backgroundColor: tone },
      disabled && { opacity: 0.45 },
    ]}
  >
    <Text style={[s.btnText, outline && { color: tone }]}>{title}</Text>
  </TouchableOpacity>
);

export const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <Text style={s.sectionTitle}>{children}</Text>
);

/**
 * What a screen shows when it has nothing.
 *
 * Worth being specific rather than drawing an empty box: on a phone there is
 * no surrounding page to explain why a list is blank, and "no marks yet" and
 * "we could not reach the school" need different answers from the reader.
 */
export const Empty = ({ text }: { text: string }) => (
  <Card style={{ alignItems: "center", paddingVertical: 28 }}>
    <Text style={s.empty}>{text}</Text>
  </Card>
);

export const ErrorNote = ({ text, onRetry }: { text: string; onRetry?: () => void }) => (
  <Card style={{ borderColor: `${T.danger}55`, backgroundColor: `${T.danger}0D` }}>
    <Text style={[s.empty, { color: T.danger, marginBottom: onRetry ? 12 : 0 }]}>{text}</Text>
    {onRetry ? <Btn title="Try again" onPress={onRetry} tone={T.danger} outline /> : null}
  </Card>
);

/**
 * Every screen's outer shell: a title, pull-to-refresh, and the three states
 * a screen can be in. Having it in one place is why no screen forgets the
 * loading spinner or leaves an error silent.
 */
export const Screen = ({
  title,
  subtitle,
  loading,
  error,
  onRefresh,
  children,
}: {
  title: string;
  subtitle?: string;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  children: React.ReactNode;
}) => {
  const [refreshing, setRefreshing] = React.useState(false);
  const pull = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    await Promise.resolve(onRefresh());
    setRefreshing(false);
  };

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.screenBody}
      refreshControl={
        onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={T.forest} /> : undefined
      }
    >
      <Text style={s.title}>{title}</Text>
      {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}

      {loading ? (
        <View style={{ paddingVertical: 48 }}>
          <ActivityIndicator color={T.forest} size="large" />
        </View>
      ) : error ? (
        <ErrorNote text={error} onRetry={onRefresh} />
      ) : (
        children
      )}
    </ScrollView>
  );
};

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: T.bg },
  screenBody: { padding: 16, paddingBottom: 48 },
  title: { fontSize: 26, fontWeight: "800", color: T.ink, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: T.muted, marginTop: 4, marginBottom: 16 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: T.muted,
    letterSpacing: 0.6,
    marginTop: 22,
    marginBottom: 10,
  },
  card: {
    backgroundColor: T.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: T.border,
    padding: 16,
    marginBottom: 12,
  },
  stat: { flex: 1, minWidth: 140 },
  statLabel: { fontSize: 11, fontWeight: "700", color: T.muted, letterSpacing: 0.6 },
  statValue: { fontSize: 26, fontWeight: "800", marginTop: 4 },
  statNote: { fontSize: 12, color: T.muted, marginTop: 2 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, alignSelf: "flex-start" },
  pillText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.4 },
  btn: { borderRadius: 12, paddingVertical: 13, alignItems: "center", justifyContent: "center" },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  empty: { fontSize: 14, color: T.muted, textAlign: "center", lineHeight: 20 },
});
