import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Alert, View } from "react-native";
import type { LeaveRequestDto, RequestStatus } from "@peopleos/shared-types";
import { longDate, num } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, Empty, ErrorBox, IconTile, Loading, Page, ProgressBar, SectionLabel } from "@/ui/kit";
import { Text } from "@/ui/text";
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
  const icon = r.kind === "COMP_OFF" ? "time-outline" : r.kind === "ENCASHMENT" ? "cash-outline" : "airplane-outline";
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconTile name={icon} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontWeight: "600", color: colors.navyDeep, fontSize: 15 }}>{title}</Text>
          <Text style={{ color: colors.muted, fontSize: 13 }}>{when}</Text>
        </View>
        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
      </View>
      <Body muted small>
        {`${num(r.days)} day${r.days === 1 ? "" : "s"}${r.halfDay ? (r.halfDay === "FIRST" ? ", first half" : ", second half") : ""}`}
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
  return (
    <Page
      title="Leave"
      subtitle={balances.data ? `Leave year ${longDate(balances.data.yearFrom)} to ${longDate(balances.data.yearTo)}` : "Balances and requests"}
      onRefresh={() => {
        void balances.refetch();
        void requests.refetch();
      }}
      refreshing={balances.isRefetching || requests.isRefetching}
    >
      <Button title="Apply for leave" icon="add-circle-outline" onPress={() => router.push("/leave-apply")} />
      <SectionLabel>Balances</SectionLabel>
      {balances.isLoading ? (
        <Loading />
      ) : balances.isError ? (
        <ErrorBox message={errorMessage(balances.error)} onRetry={() => void balances.refetch()} />
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 }}>
          {balances.data?.items
            .filter((b) => b.leaveType.kind !== "WFH")
            .map((b) => {
              const total = (b.available ?? 0) + b.used + (b.pending ?? 0);
              return (
                <Card key={b.leaveType.id} style={{ width: "48.2%", gap: 6, padding: 14 }}>
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, fontWeight: "500" }}>
                    {b.leaveType.name}
                  </Text>
                  <Text style={{ fontSize: b.leaveType.unlimited ? 20 : 30, lineHeight: 38, fontWeight: "800", color: colors.navyDeep, letterSpacing: -0.5 }}>{b.leaveType.unlimited ? "No limit" : num(b.available ?? 0)}</Text>
                  {b.leaveType.unlimited ? null : <ProgressBar value={total > 0 ? b.used / total : 0} />}
                  <Text style={{ color: colors.subtle, fontSize: 12 }}>{b.leaveType.unlimited ? `${num(b.used)} taken` : `${num(b.used)} used${b.pending ? `, ${num(b.pending)} waiting` : ""}`}</Text>
                </Card>
              );
            })}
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
          <Empty icon="airplane-outline" title="No leave requests yet" text="Apply for leave and it shows up here with its status." />
        </Card>
      )}
    </Page>
  );
}
