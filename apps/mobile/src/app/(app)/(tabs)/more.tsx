import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Alert, Text, View } from "react-native";
import { useAuth } from "@/lib/auth";
import { API_URL } from "@/lib/config";
import { api } from "@/lib/session";
import { Avatar, Badge, Body, Button, Card, Row, Screen, SectionLabel } from "@/ui/kit";
import { colors } from "@/ui/theme";

export default function MoreScreen() {
  const { user, signOut } = useAuth();
  const unread = useQuery({ queryKey: ["notifications", "unread"], queryFn: () => api.notifications.unreadCount(), refetchInterval: 60_000 });
  const n = unread.data?.unread ?? 0;
  return (
    <Screen>
      <Card style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Avatar name={user?.displayName ?? "?"} size={56} />
        <View style={{ gap: 2, flexShrink: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: colors.navyDeep }}>{user?.displayName}</Text>
          <Body muted>{user?.email}</Body>
        </View>
      </Card>

      <SectionLabel>Your things</SectionLabel>
      <Card style={{ paddingVertical: 4 }}>
        <Row icon="notifications-outline" label="Notifications" value={n > 0 ? <Badge tone="primary">{`${n} new`}</Badge> : undefined} onPress={() => router.push("/notifications")} />
        <Row icon="calendar-outline" label="My attendance" onPress={() => router.push("/attendance")} />
        <Row icon="laptop-outline" label="My assets" onPress={() => router.push("/assets")} />
        <Row icon="chatbubble-ellipses-outline" label="Helpdesk" onPress={() => router.push("/helpdesk")} />
      </Card>

      <SectionLabel>Account</SectionLabel>
      <Card style={{ gap: 12 }}>
        <Button
          title="Sign out"
          variant="secondary"
          onPress={() =>
            Alert.alert("Sign out?", "You will need your password to sign in again.", [
              { text: "Stay signed in", style: "cancel" },
              { text: "Sign out", style: "destructive", onPress: () => void signOut() },
            ])
          }
        />
        <View>
          <Body muted small>{`Connected to ${API_URL.replace(/^https?:\/\//, "")}`}</Body>
        </View>
      </Card>
    </Screen>
  );
}
