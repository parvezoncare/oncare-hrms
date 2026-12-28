import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { api } from "@/lib/session";
import { gradient } from "./theme";

/** Screen options that paint the navigation header with the Oncare purple gradient. */
export const brandHeader = {
  headerBackground: () => <LinearGradient {...gradient} style={{ flex: 1 }} />,
  headerTintColor: "#FFFFFF",
  headerTitleStyle: { color: "#FFFFFF", fontWeight: "700" as const, fontSize: 17 },
  headerShadowVisible: false,
  headerBackTitle: "Back",
};

/** A bell with a red dot when there is something unread. Opens the notifications screen. */
export function NotificationBell() {
  const unread = useQuery({ queryKey: ["notifications", "unread"], queryFn: () => api.notifications.unreadCount(), refetchInterval: 60_000 });
  const n = unread.data?.unread ?? 0;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={n > 0 ? `Notifications, ${n} new` : "Notifications"} onPress={() => router.push("/notifications")} hitSlop={10} style={{ marginRight: 14 }}>
      <Ionicons name="notifications-outline" size={24} color="#FFFFFF" />
      {n > 0 ? <View style={{ position: "absolute", right: -1, top: -1, width: 10, height: 10, borderRadius: 5, backgroundColor: "#FF5C7A", borderWidth: 1.5, borderColor: "#5B1DB8" }} /> : null}
    </Pressable>
  );
}
