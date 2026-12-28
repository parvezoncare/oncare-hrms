import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { tap } from "@/lib/haptics";
import { api } from "@/lib/session";
import { gradient } from "./theme";

/** Screen options that paint the navigation header with the Oncare purple gradient. */
export const brandHeader = {
  headerBackground: () => <LinearGradient {...gradient} style={{ flex: 1 }} />,
  headerTintColor: "#FFFFFF",
  headerTitleStyle: { color: "#FFFFFF", fontFamily: "Lexend_600SemiBold", fontSize: 17 },
  headerShadowVisible: false,
  headerBackTitle: "Back",
};

/** A glass-style bell with a red dot when something is unread. Opens the notifications screen. */
export function NotificationBell() {
  const unread = useQuery({ queryKey: ["notifications", "unread"], queryFn: () => api.notifications.unreadCount(), refetchInterval: 60_000 });
  const n = unread.data?.unread ?? 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={n > 0 ? `Notifications, ${n} new` : "Notifications"}
      onPress={() => {
        tap();
        router.push("/notifications");
      }}
      hitSlop={8}
      style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(255,255,255,0.18)", borderWidth: 1, borderColor: "rgba(255,255,255,0.28)", alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}
    >
      <Ionicons name="notifications-outline" size={21} color="#FFFFFF" />
      {n > 0 ? <View style={{ position: "absolute", right: 9, top: 9, width: 10, height: 10, borderRadius: 5, backgroundColor: "#FF5C7A", borderWidth: 1.5, borderColor: "#5B1DB8" }} /> : null}
    </Pressable>
  );
}
