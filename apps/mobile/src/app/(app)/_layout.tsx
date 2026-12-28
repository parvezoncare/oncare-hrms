import { Stack } from "expo-router";
import { colors } from "@/ui/theme";

/** The tabs sit at the bottom; everything else opens on top with a back button. */
export default function AppLayout() {
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: colors.surface }, headerTintColor: colors.primary, headerTitleStyle: { color: colors.text }, contentStyle: { backgroundColor: colors.background }, headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="leave-apply" options={{ title: "Apply for leave", presentation: "modal" }} />
      <Stack.Screen name="payslip/[id]" options={{ title: "Payslip" }} />
      <Stack.Screen name="attendance" options={{ title: "My attendance" }} />
      <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
      <Stack.Screen name="assets" options={{ title: "My assets" }} />
      <Stack.Screen name="helpdesk/index" options={{ title: "Helpdesk" }} />
      <Stack.Screen name="helpdesk/new" options={{ title: "Raise a ticket", presentation: "modal" }} />
      <Stack.Screen name="helpdesk/[id]" options={{ title: "Ticket" }} />
    </Stack>
  );
}
