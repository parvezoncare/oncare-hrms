import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { View } from "react-native";
import type { BgvItemDto } from "@peopleos/shared-types";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, ErrorBox, Loading, ProgressBar, Screen, SectionLabel } from "@/ui/kit";
import { Text } from "@/ui/text";
import { colors } from "@/ui/theme";

const OVERALL_LABEL = { NOT_STARTED: "Not started", WAITING_FOR_HR: "Waiting for HR", NEEDS_CORRECTION: "Needs correction", FULLY_VERIFIED: "Fully verified" } as const;
const OVERALL_TONE = { NOT_STARTED: "neutral", WAITING_FOR_HR: "warning", NEEDS_CORRECTION: "danger", FULLY_VERIFIED: "success" } as const;
const STATUS_TONE = { PENDING: "warning", VERIFIED: "success", REJECTED: "danger", WAIVED: "neutral" } as const;
const STATUS_LABEL = { PENDING: "Waiting", VERIFIED: "Verified", REJECTED: "Rejected", WAIVED: "Waived" } as const;

function ItemRow({ item }: { item: BgvItemDto }) {
  return (
    <View style={{ gap: 4, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 14, fontWeight: "600", color: colors.navyDeep }}>
          {item.label}
          {!item.optional ? " *" : ""}
        </Text>
        <Badge tone={STATUS_TONE[item.status]}>{item.notApplicable ? "Not applicable" : STATUS_LABEL[item.status]}</Badge>
      </View>
      {item.mismatch && item.mismatchNote ? (
        <Body small muted>
          {item.mismatchNote}
        </Body>
      ) : null}
      {item.status === "REJECTED" && item.hrRemarks ? (
        <Body small muted>
          {`Rejected: ${item.hrRemarks}`}
        </Body>
      ) : null}
    </View>
  );
}

/** Read-only on the phone: consent, and every item's status. Fill in a check or attach a file on the web app. */
export default function BgvScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["bgv", "me"], queryFn: () => api.auth.me(), staleTime: 60_000 });
  const employeeId = q.data?.employeeId ?? null;
  const record = useQuery({ queryKey: ["bgv", "record", employeeId], queryFn: () => api.bgv.get(employeeId!), enabled: !!employeeId });
  const consent = useMutation({
    mutationFn: () => api.bgv.consent(employeeId!),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["bgv", "record", employeeId] }),
  });

  if (q.isLoading || record.isLoading) return <Screen><Loading /></Screen>;
  if (!employeeId) return <Screen><ErrorBox message="No employee profile is linked to your sign-in." /></Screen>;
  if (record.isError || !record.data) return <Screen><ErrorBox message={errorMessage(record.error)} onRetry={() => void record.refetch()} /></Screen>;
  const d = record.data;
  const done = d.progress.verified + d.progress.waived;

  return (
    <Screen onRefresh={() => void record.refetch()} refreshing={record.isRefetching}>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colors.navyDeep }}>Background verification</Text>
          <Badge tone={OVERALL_TONE[d.overallStatus]}>{OVERALL_LABEL[d.overallStatus]}</Badge>
        </View>
        <ProgressBar value={d.progress.total ? done / d.progress.total : 0} />
        <Body small muted>{`${done} of ${d.progress.total} checks done`}</Body>
        {!d.consent ? (
          d.can.submit ? (
            <Button title="I consent to this verification" loading={consent.isPending} onPress={() => consent.mutate()} />
          ) : (
            <Body small muted>
              Waiting for the employee to give consent.
            </Body>
          )
        ) : null}
      </Card>
      {d.consent ? (
        <Card>
          <SectionLabel>The 13 checks</SectionLabel>
          <Body small muted>
            Fill in a check or attach a file on the web app; here you can see where things stand.
          </Body>
          {d.items.map((item) => (
            <ItemRow key={item.checkType} item={item} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
