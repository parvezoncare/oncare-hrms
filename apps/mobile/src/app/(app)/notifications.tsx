import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { Pressable, View } from "react-native";
import { Text } from "@/ui/text";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Body, Button, Card, Empty, ErrorBox, IconTile, Loading, Screen } from "@/ui/kit";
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
          <Empty icon="notifications-off-outline" title="Nothing yet" text="Approvals and decisions show up here." />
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
            <Card style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", backgroundColor: n.read ? colors.surface : "#FBF8FF", borderColor: n.read ? colors.border : colors.borderStrong }}>
              <IconTile name={n.read ? "notifications-outline" : "notifications"} size={38} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontWeight: n.read ? "500" : "700", color: colors.navyDeep, fontSize: 15 }}>{n.title}</Text>
                {n.body ? <Body muted>{n.body}</Body> : null}
                <Body small muted>{dateTime(n.createdAt)}</Body>
              </View>
              {!n.read ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, marginTop: 6 }} /> : null}
            </Card>
          </Pressable>
        ))
      )}
    </Screen>
  );
}
