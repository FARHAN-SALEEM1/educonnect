import { Stack, router, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import "react-native-reanimated";

import { SessionProvider, useSession } from "../src/session";
import { T } from "../src/theme";

export { ErrorBoundary } from "expo-router";

SplashScreen.preventAutoHideAsync();

/**
 * Who is allowed where.
 *
 * Kept in one place rather than guarded screen by screen: a teacher who
 * deep-links into a parent route, or a signed-out phone restored from the
 * app switcher, both land here and are moved somewhere they belong. The web
 * app does the same thing with its role guards — this is that rule, once.
 */
const Gate = () => {
  const { user, starting } = useSession();
  const segments = useSegments();

  useEffect(() => {
    if (starting) return;
    SplashScreen.hideAsync().catch(() => {});

    const group = segments[0];
    if (!user) {
      if (group !== "login") router.replace("/login");
      return;
    }

    const home = user.role === "TEACHER" ? "/(teacher)" : "/(parent)";
    const mine = user.role === "TEACHER" ? "(teacher)" : "(parent)";

    /**
     * An admin or the platform owner can sign in here — the API lets them —
     * but neither has screens on a phone, so they are shown the parent-side
     * notices and messages rather than a blank portal.
     */
    if (group !== mine) router.replace(home as never);
  }, [user, starting, segments]);

  if (starting) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: T.bg }}>
        <ActivityIndicator size="large" color={T.forest} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="(parent)" />
      <Stack.Screen name="(teacher)" />
    </Stack>
  );
};

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Gate />
    </SessionProvider>
  );
}
