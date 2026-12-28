import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { Text } from "@/ui/text";
import type { TicketListItemDto } from "@peopleos/shared-types";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { TICKET_STATUS } from "@/lib/ticket-status";
import { Badge, Body, Button, Card, Empty, ErrorBox, IconTile, Loading, Screen } from "@/ui/kit";
import { colors } from "@/ui/theme";

export default function HelpdeskScreen() {
  const q = useQuery({ queryKey: ["helpdesk", "mine"], queryFn: () => api.helpdesk.mine({ page: 1, pageSize: 30 }) });
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Button title="Raise a ticket" icon="add-circle-outline" onPress={() => router.push("/helpdesk/new")} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.items.length > 0 ? (
        q.data.items.map((t: TicketListItemDto) => (
          <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`Ticket ${t.number}: ${t.subject}`} onPress={() => router.push({ pathname: "/helpdesk/[id]", params: { id: t.id } })}>
            <Card style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <IconTile name="chatbubble-ellipses-outline" />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={2} style={{ fontWeight: "600", color: colors.navyDeep, fontSize: 15 }}>{t.subject}</Text>
                  <Body small muted>{`#${t.number} · ${t.replies} repl${t.replies === 1 ? "y" : "ies"} · ${dateTime(t.updatedAt)}`}</Body>
                </View>
              </View>
              <Badge tone={TICKET_STATUS[t.status].tone}>{TICKET_STATUS[t.status].label}</Badge>
            </Card>
          </Pressable>
        ))
      ) : (
        <Card>
          <Empty icon="chatbubbles-outline" title="No tickets" text="Raise one when you need help from HR or support." />
        </Card>
      )}
    </Screen>
  );
}
