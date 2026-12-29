import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { router } from "expo-router";
import { Alert, View } from "react-native";
import { useAuth } from "@/lib/auth";
import { API_URL } from "@/lib/config";
import { api } from "@/lib/session";
import { NotificationBell } from "@/ui/header";
import { Avatar, Badge, Button, Card, Row, SectionLabel } from "@/ui/kit";
import { Page } from "@/ui/kit";
import { Text } from "@/ui/text";

export default function MoreScreen() {
  const { user, signOut } = useAuth();
  const unread = useQuery({ queryKey: ["notifications", "unread"], queryFn: () => api.notifications.unreadCount(), refetchInterval: 60_000 });
  const n = unread.data?.unread ?? 0;
  const hero = (
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ color: "#FFFFFF", fontSize: 28, fontWeight: "800", letterSpacing: -0.5 }}>More</Text>
        <NotificationBell />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ borderWidth: 2, borderColor: "rgba(255,255,255,0.55)", borderRadius: 38, padding: 2 }}>
          <Avatar name={user?.displayName ?? "?"} size={62} />
        </View>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <Text numberOfLines={1} style={{ color: "#FFFFFF", fontSize: 20, fontWeight: "700" }}>
            {user?.displayName}
          </Text>
          <Text numberOfLines={1} style={{ color: "rgba(255,255,255,0.78)", fontSize: 13 }}>
            {user?.email}
          </Text>
        </View>
      </View>
    </View>
  );
  return (
    <Page hero={hero}>
      <SectionLabel>Your things</SectionLabel>
      <Card style={{ paddingVertical: 4, paddingHorizontal: 14, gap: 0 }}>
        <Row divider icon="notifications-outline" label="Notifications" value={n > 0 ? <Badge tone="primary">{`${n} new`}</Badge> : undefined} onPress={() => router.push("/notifications")} />
        <Row divider icon="calendar-outline" label="My attendance" onPress={() => router.push("/attendance")} />
        <Row divider icon="laptop-outline" label="My assets" onPress={() => router.push("/assets")} />
        <Row divider icon="chatbubble-ellipses-outline" label="Helpdesk" onPress={() => router.push("/helpdesk")} />
        <Row divider icon="book-outline" label="Policies" onPress={() => router.push("/policies")} />
        <Row icon="shield-checkmark-outline" label="Background verification" onPress={() => router.push("/bgv")} />
      </Card>
      <SectionLabel>Account</SectionLabel>
      <Card style={{ gap: 14 }}>
        <Button
          title="Sign out"
          variant="secondary"
          icon="log-out-outline"
          onPress={() =>
            Alert.alert("Sign out?", "You will need your password to sign in again.", [
              { text: "Stay signed in", style: "cancel" },
              { text: "Sign out", style: "destructive", onPress: () => void signOut() },
            ])
          }
        />
      </Card>
      <View style={{ alignItems: "center", gap: 2, paddingVertical: 6 }}>
        <Text style={{ color: "#8A84A6", fontSize: 12 }}>{`Oncare ${Constants.expoConfig?.version ?? ""}`.trim()}</Text>
        <Text style={{ color: "#B5AFCB", fontSize: 11 }}>{API_URL.replace(/^https?:\/\//, "").replace(/\/api\/v1$/, "")}</Text>
      </View>
    </Page>
  );
}
