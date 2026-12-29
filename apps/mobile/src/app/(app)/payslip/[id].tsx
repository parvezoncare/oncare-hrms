import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { Text } from "@/ui/text";
import { monthLabel, money } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Card, Divider, ErrorBox, Hero, Loading, Screen, SectionLabel } from "@/ui/kit";
import { colors } from "@/ui/theme";

function Line({ label, amount, bold }: { label: string; amount: number; bold?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 6 }}>
      <Text style={{ color: colors.text, fontSize: 14, flexShrink: 1, fontWeight: bold ? "700" : "400" }}>{label}</Text>
      <Text style={{ color: colors.text, fontSize: 14, fontWeight: bold ? "700" : "400" }}>{money(amount)}</Text>
    </View>
  );
}

export default function PayslipScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["payroll", "payslip", id], queryFn: () => api.payroll.payslip(String(id)) });
  const p = q.data;
  return (
    <Screen>
      <Stack.Screen options={{ title: p ? `Payslip, ${monthLabel(p.month)}` : "Payslip" }} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError || !p ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Hero style={{ alignItems: "center", gap: 4, paddingVertical: 28 }}>
            <Text style={{ color: "rgba(255,255,255,0.78)", fontSize: 13 }}>{`Take-home pay, ${monthLabel(p.month)}`}</Text>
            <Text style={{ color: "#FFFFFF", fontSize: 38, lineHeight: 50, fontWeight: "800", letterSpacing: -1 }}>{money(p.net)}</Text>
            <View style={{ backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
              <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "500" }}>{`${p.paidDays} of ${p.monthDays} days paid`}</Text>
            </View>
          </Hero>
          {p.held ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Badge tone="warning">Held</Badge>
              <Body small muted>This amount is paid with next month&apos;s payroll, because you joined after the 25th.</Body>
            </Card>
          ) : null}
          <SectionLabel>Earnings</SectionLabel>
          <Card style={{ gap: 0 }}>
            {p.earnings.map((e) => (
              <Line key={e.code} label={e.label} amount={e.earned} />
            ))}
            {p.additions.map((a, i) => (
              <Line key={`${a.code}-${i}`} label={a.label} amount={a.amount} />
            ))}
            <Divider />
            <Line label="Total earnings" amount={p.gross} bold />
          </Card>
          <SectionLabel>Deductions</SectionLabel>
          <Card style={{ gap: 0 }}>
            {p.deductions.length === 0 ? <Line label="None" amount={0} /> : p.deductions.map((d, i) => <Line key={`${d.code}-${i}`} label={d.label} amount={d.amount} />)}
            <Divider />
            <Line label="Total deductions" amount={p.totalDeductions} bold />
          </Card>
          {p.lopDays > 0 ? <Body muted small>{`${p.lopDays} day${p.lopDays === 1 ? "" : "s"} not paid this month, so the earnings above are for ${p.paidDays} paid days.`}</Body> : null}
          <Body muted small>For a printable copy, open this payslip on the website.</Body>
        </>
      )}
    </Screen>
  );
}
