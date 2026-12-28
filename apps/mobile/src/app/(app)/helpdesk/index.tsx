import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import type { TicketListItemDto } from "@peopleos/shared-types";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { TICKET_STATUS } from "@/lib/ticket-status";
import { Badge, Body, Button, Card, Empty, ErrorBox, Loading, Screen } from "@/ui/kit";
import { colors } from "@/ui/theme";

export default function HelpdeskScreen() {
  const q = useQuery({ queryKey: ["helpdesk", "mine"], queryFn: () => api.helpdesk.mine({ page: 1, pageSize: 30 }) });
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Button title="Raise a ticket" onPress={() => router.push("/helpdesk/new")} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.items.length > 0 ? (
        q.data.items.map((t: TicketListItemDto) => (
          <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`Ticket ${t.number}: ${t.subject}`} onPress={() => router.push({ pathname: "/helpdesk/[id]", params: { id: t.id } })}>
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontWeight: "600", color: colors.text, flexShrink: 1 }}>{`#${t.number} ${t.subject}`}</Text>
                <Badge tone={TICKET_STATUS[t.status].tone}>{TICKET_STATUS[t.status].label}</Badge>
              </View>
              <Body small muted>{`${t.replies} repl${t.replies === 1 ? "y" : "ies"} · updated ${dateTime(t.updatedAt)}`}</Body>
            </Card>
          </Pressable>
        ))
      ) : (
        <Card>
          <Empty title="No tickets" text="Raise one when you need help from HR or support." />
        </Card>
      )}
    </Screen>
  );
}
