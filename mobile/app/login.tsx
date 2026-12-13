import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { useSession } from "../src/session";
import { T } from "../src/theme";

export default function Login() {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError("Enter your email address and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (e: any) {
      /**
       * The server says the same thing for an unknown address as for a wrong
       * password, on purpose — repeating its message keeps that true here
       * instead of inventing a more "helpful" one that leaks which it was.
       */
      setError(e?.message ?? "Could not sign you in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: T.forest }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <View style={s.brand}>
          <Text style={s.logo}>EduConnect</Text>
          <Text style={s.tagline}>One platform. Every school. Every role.</Text>
        </View>

        <View style={s.card}>
          <Text style={s.heading}>Sign in</Text>
          <Text style={s.sub}>Use the email address your school gave you.</Text>

          <Text style={s.label}>EMAIL ADDRESS</Text>
          <TextInput
            style={s.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="you@school.edu"
            placeholderTextColor={T.muted}
            editable={!busy}
          />

          <Text style={s.label}>PASSWORD</Text>
          <TextInput
            style={s.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            placeholder="••••••••"
            placeholderTextColor={T.muted}
            editable={!busy}
            onSubmitEditing={submit}
            returnKeyType="go"
          />

          {error ? <Text style={s.error}>{error}</Text> : null}

          <TouchableOpacity
            style={[s.button, busy && { opacity: 0.6 }]}
            onPress={submit}
            disabled={busy}
            activeOpacity={0.85}
          >
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={s.buttonText}>Sign In →</Text>
            )}
          </TouchableOpacity>

          <Text style={s.foot}>
            Parents and teachers only. Ask your school office if you have not
            been given an account.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: "center", padding: 22 },
  brand: { alignItems: "center", marginBottom: 28 },
  logo: { fontSize: 32, fontWeight: "800", color: "#fff", letterSpacing: -0.8 },
  tagline: { color: T.lightMint, marginTop: 6, fontSize: 13 },
  card: { backgroundColor: T.card, borderRadius: 20, padding: 22 },
  heading: { fontSize: 22, fontWeight: "800", color: T.ink },
  sub: { fontSize: 13, color: T.muted, marginTop: 4, marginBottom: 18 },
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
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    color: T.ink,
    backgroundColor: T.paper,
  },
  error: { color: T.danger, fontSize: 13, marginTop: 14, lineHeight: 18 },
  button: {
    backgroundColor: T.forest,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: 20,
  },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  foot: { fontSize: 12, color: T.muted, textAlign: "center", marginTop: 16, lineHeight: 17 },
});
