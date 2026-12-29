import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { brandHeader } from "@/ui/header";
import { colors } from "@/ui/theme";

/** The tabs sit at the bottom; everything else opens on top with a back button. */
export default function AppLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ ...brandHeader, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="leave-apply" options={{ title: "Apply for leave", presentation: "modal" }} />
        <Stack.Screen name="payslip/[id]" options={{ title: "Payslip" }} />
        <Stack.Screen name="attendance" options={{ title: "My attendance" }} />
        <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="assets" options={{ title: "My assets" }} />
        <Stack.Screen name="helpdesk/index" options={{ title: "Helpdesk" }} />
        <Stack.Screen name="helpdesk/new" options={{ title: "Raise a ticket", presentation: "modal" }} />
        <Stack.Screen name="helpdesk/[id]" options={{ title: "Ticket" }} />
        <Stack.Screen name="policies/index" options={{ title: "Policies" }} />
        <Stack.Screen name="policies/[id]" options={{ title: "Policy" }} />
        <Stack.Screen name="bgv/index" options={{ title: "Background verification" }} />
      </Stack>
    </>
  );
}
