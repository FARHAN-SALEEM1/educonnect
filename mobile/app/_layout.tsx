import { Stack, router, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import "react-native-reanimated";

import { SessionProvider, Settling, groupFor, pathFor, useSession } from "../src/session";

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

    if (segments[0] !== groupFor(user)) router.replace(pathFor(user) as never);
  }, [user, starting, segments]);

  if (starting) return <Settling />;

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
