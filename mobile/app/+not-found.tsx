import { Link, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { T } from "../src/theme";

export default function NotFound() {
  return (
    <>
      <Stack.Screen options={{ title: "Not found" }} />
      <View style={s.page}>
        <Text style={s.title}>That screen does not exist.</Text>
        <Link href="/" style={s.link}>
          <Text style={s.linkText}>Go back to your dashboard</Text>
        </Link>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: T.bg },
  title: { fontSize: 18, fontWeight: "700", color: T.ink },
  link: { marginTop: 16, paddingVertical: 12 },
  linkText: { color: T.forest, fontWeight: "700" },
});
