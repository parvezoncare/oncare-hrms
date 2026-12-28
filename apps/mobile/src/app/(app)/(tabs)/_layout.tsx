import { Tabs } from "expo-router";
import { useAuth } from "@/lib/auth";
import { FloatingTabBar } from "@/ui/tab-bar";
import { colors } from "@/ui/theme";

export default function TabsLayout() {
  const { can } = useAuth();
  const approver = can("leave:approve") || can("attendance:approve") || can("expense:approve");
  return (
    <Tabs tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="leave" options={{ title: "Leave", href: can("leave:apply") ? undefined : null }} />
      <Tabs.Screen name="payslips" options={{ title: "Pay", href: can("payroll:view") ? undefined : null }} />
      <Tabs.Screen name="approvals" options={{ title: "Approvals", href: approver ? undefined : null }} />
      <Tabs.Screen name="more" options={{ title: "More" }} />
    </Tabs>
  );
}
