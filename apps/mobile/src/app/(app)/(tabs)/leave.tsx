import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { Alert, Text, View } from "react-native";
import type { LeaveRequestDto, RequestStatus } from "@peopleos/shared-types";
import { longDate, num } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, Empty, ErrorBox, Loading, Screen, SectionLabel, Title } from "@/ui/kit";
import { colors } from "@/ui/theme";

const STATUS: Record<RequestStatus, { label: string; tone: "warning" | "success" | "danger" | "neutral" }> = {
  PENDING: { label: "Waiting", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

function RequestRow({ r, onCancel, cancelling }: { r: LeaveRequestDto; onCancel: () => void; cancelling: boolean }) {
  const title = r.kind === "COMP_OFF" ? "Comp-off claim" : r.kind === "ENCASHMENT" ? `Encashment: ${r.leaveType.name}` : r.leaveType.name;
  const when = r.kind === "LEAVE" ? (r.fromDate === r.toDate ? longDate(r.fromDate) : `${longDate(r.fromDate)} to ${longDate(r.toDate)}`) : longDate(r.fromDate);
  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontWeight: "600", color: colors.text, flexShrink: 1 }}>{title}</Text>
        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
      </View>
      <Body muted>
        {when} · {num(r.days)} day{r.days === 1 ? "" : "s"}
        {r.halfDay ? (r.halfDay === "FIRST" ? " · first half" : " · second half") : ""}
      </Body>
      {r.approval.steps.length > 1 && r.status === "PENDING" ? <Body small muted>{`Step ${r.approval.step + 1} of ${r.approval.steps.length}: ${r.approval.steps[r.approval.step]?.label ?? ""}`}</Body> : null}
      {r.decisionNote ? <Body small muted>{r.decisionNote}</Body> : null}
      {r.can.cancel ? <Button title="Cancel request" variant="secondary" small loading={cancelling} onPress={onCancel} /> : null}
    </Card>
  );
}

export default function LeaveScreen() {
  const qc = useQueryClient();
  const balances = useQuery({ queryKey: ["leave", "balances"], queryFn: () => api.leave.myBalances() });
  const requests = useQuery({ queryKey: ["leave", "requests"], queryFn: () => api.leave.myRequests({ page: 1, pageSize: 20 }) });
  const cancel = useMutation({
    mutationFn: (id: string) => api.leave.cancel(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["leave"] }),
    onError: (e) => Alert.alert("Could not cancel", errorMessage(e)),
  });
  const refreshing = balances.isRefetching || requests.isRefetching;
  return (
    <Screen
      onRefresh={() => {
        void balances.refetch();
        void requests.refetch();
      }}
      refreshing={refreshing}
    >
      <Title sub={balances.data ? `Leave year ${longDate(balances.data.yearFrom)} to ${longDate(balances.data.yearTo)}` : undefined}>Leave</Title>
      <Link href="/leave-apply" asChild>
        <Button title="Apply for leave" onPress={() => undefined} />
      </Link>

      <SectionLabel>Balances</SectionLabel>
      {balances.isLoading ? (
        <Loading />
      ) : balances.isError ? (
        <ErrorBox message={errorMessage(balances.error)} onRetry={() => void balances.refetch()} />
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {balances.data?.items
            .filter((b) => b.leaveType.kind !== "WFH")
            .map((b) => (
              <Card key={b.leaveType.id} style={{ width: "48%", gap: 2 }}>
                <Text style={{ color: colors.muted, fontSize: 13 }}>{b.leaveType.name}</Text>
                <Text style={{ fontSize: 26, fontWeight: "700", color: colors.text }}>{b.leaveType.unlimited ? "No limit" : num(b.available ?? 0)}</Text>
                <Text style={{ color: colors.subtle, fontSize: 12 }}>{b.leaveType.unlimited ? `${num(b.used)} taken` : `${num(b.used)} used${b.pending ? `, ${num(b.pending)} waiting` : ""}`}</Text>
              </Card>
            ))}
        </View>
      )}

      <SectionLabel>My requests</SectionLabel>
      {requests.isLoading ? (
        <Loading />
      ) : requests.isError ? (
        <ErrorBox message={errorMessage(requests.error)} onRetry={() => void requests.refetch()} />
      ) : requests.data && requests.data.items.length > 0 ? (
        requests.data.items.map((r) => <RequestRow key={r.id} r={r} cancelling={cancel.isPending && cancel.variables === r.id} onCancel={() => cancel.mutate(r.id)} />)
      ) : (
        <Card>
          <Empty title="No leave requests yet" text="Apply for leave and it shows up here with its status." />
        </Card>
      )}
    </Screen>
  );
}
