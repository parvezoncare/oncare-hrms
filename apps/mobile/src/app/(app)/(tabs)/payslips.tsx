import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { monthLabel, money } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Body, Card, Empty, ErrorBox, Loading, Screen, Title } from "@/ui/kit";
import { colors } from "@/ui/theme";

export default function PayslipsScreen() {
  const q = useQuery({ queryKey: ["payroll", "mine"], queryFn: () => api.payroll.mine() });
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Title sub="Your pay for each month, once payroll for it is final.">Payslips</Title>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.items.length > 0 ? (
        q.data.items.map((p) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Payslip for ${monthLabel(p.month)}, take-home ${money(p.net)}`} onPress={() => router.push({ pathname: "/payslip/[id]", params: { id: p.id } })}>
            <Card style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ gap: 2 }}>
                <Text style={{ fontWeight: "600", color: colors.text, fontSize: 16 }}>{monthLabel(p.month)}</Text>
                <Body muted small>{`${p.paidDays} of ${p.monthDays} days paid`}</Body>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={{ fontWeight: "700", color: colors.text, fontSize: 16 }}>{money(p.net)}</Text>
                <Body muted small>take-home</Body>
              </View>
            </Card>
          </Pressable>
        ))
      ) : (
        <Card>
          <Empty title="No payslips yet" text="Your payslip appears here when payroll for a month is final." />
        </Card>
      )}
    </Screen>
  );
}
