import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

import { api } from "../api";
import { getChoice, setLang, t, useLang } from "../i18n";
import { useSession } from "../session";
import { T } from "../theme";
import { Btn, Card, Screen, SectionTitle } from "../ui";

type Me = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  institute?: { name?: string } | null;
};

const ROLE_LABEL: Record<string, string> = {
  SUPERADMIN: "Platform administrator",
  ADMIN: "Institute administrator",
  TEACHER: "Teacher",
  PARENT: "Parent",
};

/**
 * The account screen both roles share, matching the web portal's Profile tab.
 *
 * The email address is shown but never editable here: on the web it is the
 * sign-in identity and only the school office can change it, and offering a
 * field the API will refuse would be worse than offering none.
 */
export default function Profile() {
  useLang();
  const { signOut } = useSession();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const load = useCallback(() => {
    setError(null);
    return api
      .me()
      .then((u: Me) => {
        setMe(u);
        setName(u?.name ?? "");
        setPhone(u?.phone ?? "");
      })
      .catch((e) => setError(e?.message ?? t("Could not load your profile.")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveDetails = async () => {
    setSavingDetails(true);
    try {
      // An emptied phone field means "remove it", which the API takes as null.
      // Sending "" instead would fail its format check for no good reason.
      const updated = await api.updateProfile({ name: name.trim(), phone: phone.trim() || null });
      setMe((prev) => ({ ...(prev as Me), ...(updated ?? {}) }));
      Alert.alert(t("Saved"), t("Your details have been updated."));
    } catch (e) {
      Alert.alert(t("Not saved"), (e as Error)?.message ?? t("Please try again."));
    } finally {
      setSavingDetails(false);
    }
  };

  const savePassword = async () => {
    if (next !== confirm) {
      Alert.alert(t("Not changed"), t("The new password and its confirmation do not match."));
      return;
    }
    setSavingPassword(true);
    try {
      /**
       * This signs every other device out, so say so rather than letting the
       * parent discover it when the tablet at home asks for a password.
       */
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      Alert.alert(
        t("Password changed"),
        t("Any other device signed in to this account has been signed out.")
      );
    } catch (e) {
      Alert.alert(t("Not changed"), (e as Error)?.message ?? t("Please try again."));
    } finally {
      setSavingPassword(false);
    }
  };

  const field = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    extra?: object
  ) => (
    <View style={s.field}>
      <Text style={s.label}>{label.toUpperCase()}</Text>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={T.muted}
        autoCapitalize="none"
        {...extra}
      />
    </View>
  );

  return (
    <Screen
      title={t("Profile")}
      subtitle={me?.institute?.name}
      loading={loading}
      error={error}
      onRefresh={load}
    >
      <Card>
        <Text style={s.name}>{me?.name}</Text>
        <Text style={s.meta}>{me?.email}</Text>
        <Text style={s.meta}>{t(ROLE_LABEL[me?.role ?? ""] ?? me?.role ?? "")}</Text>
      </Card>

      <SectionTitle>{t("YOUR DETAILS")}</SectionTitle>
      <Card>
        {field(t("Full name"), name, setName, { autoCapitalize: "words" })}
        {field(t("Phone"), phone, setPhone, { keyboardType: "phone-pad" })}
        <Text style={s.hint}>
          {t("The school office changes your email address \u2014 it is how you sign in.")}
        </Text>
        <Btn
          title={savingDetails ? t("Saving\u2026") : t("Save details")}
          onPress={saveDetails}
          disabled={savingDetails || !name.trim()}
        />
      </Card>

      <SectionTitle>{t("PASSWORD")}</SectionTitle>
      <Card>
        {field(t("Current password"), current, setCurrent, { secureTextEntry: true })}
        {field(t("New password"), next, setNext, { secureTextEntry: true })}
        {field(t("Confirm new password"), confirm, setConfirm, { secureTextEntry: true })}
        <Text style={s.hint}>
          {t("Changing this signs out every other device using this account.")}
        </Text>
        <Btn
          title={savingPassword ? t("Changing\u2026") : t("Change password")}
          onPress={savePassword}
          disabled={savingPassword || !current || next.length < 8 || !confirm}
        />
      </Card>

      {/**
       * Offered to a guardian and to nobody else, because a guardian is the
       * only reader the app has Urdu for — see src/i18n.ts. A teacher given
       * the switch would turn it on and find their own screens unchanged.
       */}
      {me?.role === "PARENT" ? (
        <>
          <SectionTitle>{t("LANGUAGE")}</SectionTitle>
          <Card>
            <View style={s.langRow}>
              {([["en", "English"], ["ur", "\u0627\u0631\u062f\u0648"]] as const).map(([code, name]) => {
                const on = getChoice() === code;
                return (
                  <TouchableOpacity
                    key={code}
                    style={[s.lang, on && s.langOn]}
                    onPress={() => setLang(code)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[s.langText, on && s.langTextOn]}>{name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>
        </>
      ) : null}

      <View style={{ marginTop: 18 }}>
        <Btn title={t("Sign out")} onPress={signOut} tone={T.danger} outline />
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  name: { fontSize: 19, fontWeight: "800", color: T.ink },
  meta: { fontSize: 13, color: T.muted, marginTop: 3 },
  field: { marginBottom: 14 },
  label: { fontSize: 11, fontWeight: "700", color: T.muted, letterSpacing: 0.6, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: T.ink,
    backgroundColor: T.paper,
  },
  hint: { fontSize: 12, color: T.muted, lineHeight: 18, marginBottom: 14 },
  langRow: { flexDirection: "row", gap: 10 },
  lang: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: T.border,
    backgroundColor: T.paper,
    alignItems: "center",
  },
  langOn: { borderColor: T.forest, backgroundColor: `${T.forest}12` },
  langText: { fontSize: 15, fontWeight: "700", color: T.muted },
  langTextOn: { color: T.forest },
});
