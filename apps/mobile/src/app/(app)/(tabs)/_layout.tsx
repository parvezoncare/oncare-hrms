import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/lib/auth";
import { LogoTile } from "@/ui/kit";
import { brandHeader, NotificationBell } from "@/ui/header";
import { colors, shadow } from "@/ui/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
const icon = (on: IconName, off: IconName) =>
  function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Ionicons name={focused ? on : off} size={size} color={color as string} />;
  };

export default function TabsLayout() {
  const { can } = useAuth();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 8);
  const approver = can("leave:approve") || can("attendance:approve") || can("expense:approve");
  return (
    <Tabs
      screenOptions={{
        ...brandHeader,
        headerRight: () => <NotificationBell />,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.subtle,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 66 + bottom, paddingTop: 8, paddingBottom: bottom, ...shadow },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", headerTitle: () => <LogoTile height={24} />, tabBarIcon: icon("home", "home-outline") }} />
      <Tabs.Screen name="leave" options={{ title: "Leave", tabBarIcon: icon("calendar", "calendar-outline"), href: can("leave:apply") ? undefined : null }} />
      <Tabs.Screen name="payslips" options={{ title: "Pay", tabBarIcon: icon("wallet", "wallet-outline"), href: can("payroll:view") ? undefined : null }} />
      <Tabs.Screen name="approvals" options={{ title: "Approvals", tabBarIcon: icon("checkmark-done-circle", "checkmark-done-circle-outline"), href: approver ? undefined : null }} />
      <Tabs.Screen name="more" options={{ title: "More", tabBarIcon: icon("grid", "grid-outline") }} />
    </Tabs>
  );
}
