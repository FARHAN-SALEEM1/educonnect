import { Tabs } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ColorValue } from "react-native";

import { T } from "../../src/theme";

/**
 * The teacher's five tabs, as the user manual lists them: Classes,
 * Attendance, Grade Entry, Messages, Notices. The two that matter on a phone
 * are the middle ones — a register taken standing in front of the class, and
 * marks entered while they are still on the paper.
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

export default function TeacherTabs() {
  return (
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
        options={{ title: "Classes", tabBarIcon: icon("person.3.fill", "groups") }}
      />
      <Tabs.Screen
        name="attendance"
        options={{ title: "Attendance", tabBarIcon: icon("checklist", "fact_check") }}
      />
      <Tabs.Screen
        name="grades"
        options={{ title: "Grade Entry", tabBarIcon: icon("square.and.pencil", "edit_note") }}
      />
      <Tabs.Screen
        name="messages"
        options={{ title: "Messages", tabBarIcon: icon("envelope.fill", "mail") }}
      />
      <Tabs.Screen
        name="notices"
        options={{ title: "Notices", tabBarIcon: icon("megaphone.fill", "campaign") }}
      />

      {/*
        Reached from the Classes tab rather than the tab bar. The five tabs
        above are the five the user manual documents, and a sixth would not
        fit a thumb's width anyway.
      */}
      <Tabs.Screen name="roster" options={{ href: null }} />
      <Tabs.Screen name="profile" options={{ href: null }} />
    </Tabs>
  );
}
