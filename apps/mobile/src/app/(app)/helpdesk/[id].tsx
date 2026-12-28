import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "@/ui/text";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, ErrorBox, Field, Loading, Screen, SectionLabel } from "@/ui/kit";
import { colors } from "@/ui/theme";
import { TICKET_STATUS } from "@/lib/ticket-status";

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const key = ["helpdesk", "one", String(id)];
  const [reply, setReply] = useState("");
  const q = useQuery({ queryKey: key, queryFn: () => api.helpdesk.get(String(id)) });
  const t = q.data;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["helpdesk"] });
  const send = useMutation({
    mutationFn: () => api.helpdesk.comment(String(id), { body: reply.trim(), internal: false }),
    onSuccess: (next) => {
      setReply("");
      qc.setQueryData(key, next);
      refresh();
    },
    onError: (e) => Alert.alert("Could not send", errorMessage(e)),
  });
  const close = useMutation({
    mutationFn: () => api.helpdesk.setStatus(String(id), "CLOSED"),
    onSuccess: (next) => {
      qc.setQueryData(key, next);
      refresh();
    },
    onError: (e) => Alert.alert("Could not close", errorMessage(e)),
  });
  const reopen = useMutation({
    mutationFn: () => api.helpdesk.reopen(String(id)),
    onSuccess: (next) => {
      qc.setQueryData(key, next);
      refresh();
    },
    onError: (e) => Alert.alert("Could not reopen", errorMessage(e)),
  });
  return (
    <Screen keyboard onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Stack.Screen options={{ title: t ? `Ticket #${t.number}` : "Ticket" }} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError || !t ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Card>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ fontWeight: "700", fontSize: 17, color: colors.text, flexShrink: 1 }}>{t.subject}</Text>
              <Badge tone={TICKET_STATUS[t.status].tone}>{TICKET_STATUS[t.status].label}</Badge>
            </View>
            <Body small muted>{`Raised ${dateTime(t.createdAt)}${t.assignee ? ` · with ${t.assignee.name}` : ""}`}</Body>
            <Body>{t.description}</Body>
          </Card>

          <SectionLabel>Replies</SectionLabel>
          {t.comments.length === 0 ? <Body muted>No replies yet.</Body> : null}
          {t.comments.map((c) => (
            <Card key={c.id} style={{ backgroundColor: c.authorIsAgent ? colors.primarySoft : colors.surface, borderColor: c.authorIsAgent ? colors.primarySoft : colors.border }}>
              <Text style={{ fontWeight: "600", color: colors.text }}>
                {c.author}
                {c.authorIsAgent ? "  (support)" : ""}
              </Text>
              <Body>{c.body}</Body>
              <Body small muted>{dateTime(c.at)}</Body>
            </Card>
          ))}

          {t.can.comment ? (
            <Card style={{ gap: 12 }}>
              <Field label="Your reply" value={reply} onChangeText={setReply} multiline numberOfLines={3} style={{ minHeight: 84, textAlignVertical: "top" }} />
              <Button title="Send reply" disabled={!reply.trim()} loading={send.isPending} onPress={() => send.mutate()} />
              {t.can.close ? <Button title="Close this ticket" variant="secondary" small loading={close.isPending} onPress={() => close.mutate()} /> : null}
            </Card>
          ) : null}
          {t.can.reopen ? <Button title="Reopen this ticket" variant="secondary" loading={reopen.isPending} onPress={() => reopen.mutate()} /> : null}
        </>
      )}
    </Screen>
  );
}
