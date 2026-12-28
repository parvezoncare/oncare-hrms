import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Body, Button, Card, Empty, ErrorBox, Loading, Screen } from "@/ui/kit";
import { colors } from "@/ui/theme";

/** The notification's link is a web page; this is the matching screen in the app, if there is one. */
function screenFor(link: string | null): Href | null {
  if (!link) return null;
  if (link.startsWith("/approvals")) return "/approvals";
  if (link.startsWith("/leave")) return "/leave";
  if (link.startsWith("/payroll")) return "/payslips";
  if (link.startsWith("/assets")) return "/assets";
  const ticket = /^\/helpdesk\/([0-9a-f-]{36})$/.exec(link);
  if (ticket) return { pathname: "/helpdesk/[id]", params: { id: ticket[1]! } };
  if (link.startsWith("/helpdesk")) return "/helpdesk";
  return null;
}

export default function NotificationsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications", "list"], queryFn: () => api.notifications.list({ page: 1, pageSize: 40 }) });
  const touch = () => {
    void qc.invalidateQueries({ queryKey: ["notifications"] });
  };
  const read = useMutation({ mutationFn: (id: string) => api.notifications.markRead(id), onSuccess: touch });
  const readAll = useMutation({ mutationFn: () => api.notifications.readAll(), onSuccess: touch });
  const items = q.data?.items ?? [];
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {items.some((n) => !n.read) ? <Button title="Mark all as read" variant="secondary" small loading={readAll.isPending} onPress={() => readAll.mutate()} /> : null}
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <Card>
          <Empty title="Nothing yet" text="Approvals and decisions show up here." />
        </Card>
      ) : (
        items.map((n) => (
          <Pressable
            key={n.id}
            accessibilityRole="button"
            accessibilityLabel={`${n.read ? "" : "Unread. "}${n.title}`}
            onPress={() => {
              if (!n.read) read.mutate(n.id);
              const to = screenFor(n.link);
              if (to) router.push(to);
            }}
          >
            <Card style={{ gap: 4, borderColor: n.read ? colors.border : colors.primary }}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                {!n.read ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} /> : null}
                <Text style={{ fontWeight: n.read ? "500" : "700", color: colors.text, flexShrink: 1 }}>{n.title}</Text>
              </View>
              {n.body ? <Body muted>{n.body}</Body> : null}
              <Body small muted>{dateTime(n.createdAt)}</Body>
            </Card>
          </Pressable>
        ))
      )}
    </Screen>
  );
}
