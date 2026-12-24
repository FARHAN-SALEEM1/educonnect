import { Tabs } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ColorValue } from "react-native";

import { Settling, groupFor, useSession } from "../../src/session";
import { ChildProvider } from "../../src/child";
import { t, useLang } from "../../src/i18n";
import { T } from "../../src/theme";

/**
 * The parent's five tabs, in the order the user manual lists them:
 * Dashboard, Grades, Fees, Messages, Notices. Attendance is a card on the
 * dashboard rather than a sixth tab — five is already a full thumb's width,
 * and a parent checks attendance alongside the day's figures, not on its own.
 */
const icon =
  (ios: string, android: string) =>
  ({ color }: { color: ColorValue }) => (
    <SymbolView
      name={{ ios, android, web: android } as never}
      size={24}
      tintColor={color}
      resizeMode="scaleAspectFit"
    />
  );

export default function ParentTabs() {
  const { user } = useSession();
  useLang();  // above the guard below: a hook has to run on every render
  /**
   * The screens below do not render until the viewer is known to belong
   * here, because mounting them is not free: each one fetches on mount.
   *
   * The gate above redirects from an effect, which runs after this subtree
   * has already rendered. "/" resolves into this group, so a cold start with
   * no session mounted the dashboard, fired its requests with no token, and
   * only then bounced to the login screen — two 401s in the server log every
   * launch, and a frame of somebody else's dashboard before the redirect
   * landed. Rendering nothing until the answer is in costs one spinner frame
   * and removes both.
   */
  if (groupFor(user) !== "(parent)") return <Settling />;

  return (
    <ChildProvider>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: T.forest,
          tabBarInactiveTintColor: T.muted,
          tabBarStyle: {
            borderTopColor: T.border,
            backgroundColor: T.card,
            height: 62,
            paddingBottom: 8,
          },
          tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{ title: t("Dashboard"), tabBarIcon: icon("house.fill", "home") }}
        />
        <Tabs.Screen
          name="grades"
          options={{ title: t("Grades"), tabBarIcon: icon("chart.bar.fill", "bar_chart") }}
        />
        <Tabs.Screen
          name="fees"
          options={{ title: t("Fees"), tabBarIcon: icon("creditcard.fill", "payments") }}
        />
        <Tabs.Screen
          name="messages"
          options={{ title: t("Messages"), tabBarIcon: icon("envelope.fill", "mail") }}
        />
        <Tabs.Screen
          name="notices"
          options={{ title: t("Notices"), tabBarIcon: icon("megaphone.fill", "campaign") }}
        />

        {/*
          Everything the web portal's parent tabs cover that will not fit in a
          thumb's width. `href: null` keeps these out of the tab bar while
          leaving them routable, so the dashboard can link to them.
        */}
        <Tabs.Screen name="attendance" options={{ href: null }} />
        <Tabs.Screen name="timetable" options={{ href: null }} />
        <Tabs.Screen name="ai" options={{ href: null }} />
        <Tabs.Screen name="report" options={{ href: null }} />
        <Tabs.Screen name="profile" options={{ href: null }} />
      </Tabs>
    </ChildProvider>
  );
}
