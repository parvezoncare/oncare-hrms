import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import type { ApprovalItemDto } from "@peopleos/shared-types";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, Empty, ErrorBox, Field, Loading, Screen, Title } from "@/ui/kit";
import { colors } from "@/ui/theme";

const KIND: Record<ApprovalItemDto["type"], string> = { LEAVE: "Leave", COMP_OFF: "Comp-off", ENCASHMENT: "Encashment", REGULARIZATION: "Attendance", SEPARATION: "Resignation", EXPENSE: "Expense" };

async function decide(item: ApprovalItemDto, body: { decision: "APPROVE" | "REJECT"; note: string }): Promise<void> {
  switch (item.type) {
    case "REGULARIZATION":
      await api.regularizations.decide(item.id, body);
      return;
    case "SEPARATION":
      await api.separations.decide(item.id, body);
      return;
    case "EXPENSE":
      await api.expenses.decide(item.id, body);
      return;
    default:
      await api.leave.decide(item.id, body);
  }
}

function Item({ item, onDone }: { item: ApprovalItemDto; onDone: () => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const send = useMutation({
    mutationFn: (d: "APPROVE" | "REJECT") => {
      if (d === "REJECT" && !note.trim()) throw new Error("Write why you are rejecting it.");
      return decide(item, { decision: d, note: note.trim() });
    },
    onSuccess: onDone,
    onError: (e) => Alert.alert("Could not save", errorMessage(e)),
  });
  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Text style={{ fontWeight: "700", color: colors.text, flexShrink: 1 }}>{item.employee.name}</Text>
        <Badge tone="primary">{KIND[item.type]}</Badge>
      </View>
      <Text style={{ color: colors.text, fontWeight: "600" }}>{item.title}</Text>
      <Body muted>{item.detail}</Body>
      {item.reason ? <Body>{item.reason}</Body> : null}
      <Body small muted>{`Asked ${dateTime(item.createdAt)}${item.approval.steps.length > 1 ? ` · step ${item.approval.step + 1} of ${item.approval.steps.length}` : ""}`}</Body>
      {rejecting ? (
        <>
          <Field label="Why are you rejecting it?" value={note} onChangeText={setNote} multiline style={{ minHeight: 72, textAlignVertical: "top" }} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button title="Back" variant="secondary" small onPress={() => setRejecting(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Reject" variant="danger" small loading={send.isPending} onPress={() => send.mutate("REJECT")} />
            </View>
          </View>
        </>
      ) : (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button title="Reject" variant="secondary" small onPress={() => setRejecting(true)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Approve" small loading={send.isPending} onPress={() => send.mutate("APPROVE")} />
          </View>
        </View>
      )}
    </Card>
  );
}

export default function ApprovalsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["approvals", "pending"], queryFn: () => api.approvals.list({ status: "PENDING", page: 1, pageSize: 30 }), refetchInterval: 120_000 });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["approvals"] });
    void qc.invalidateQueries({ queryKey: ["leave"] });
  };
  const waiting = q.data?.items.filter((i) => i.can.decide) ?? [];
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Title sub="Requests waiting for you.">Approvals</Title>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : waiting.length > 0 ? (
        waiting.map((i) => <Item key={`${i.type}-${i.id}`} item={i} onDone={refresh} />)
      ) : (
        <Card>
          <Empty title="Nothing is waiting for you" text="New requests from your team show up here." />
        </Card>
      )}
    </Screen>
  );
}
