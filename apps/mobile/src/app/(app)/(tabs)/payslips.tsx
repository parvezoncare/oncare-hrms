import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { monthLabel, money } from "@/lib/format";
import { tap } from "@/lib/haptics";
import { api, errorMessage } from "@/lib/session";
import { Card, Empty, ErrorBox, IconTile, Loading, Page } from "@/ui/kit";
import { Text } from "@/ui/text";
import { colors } from "@/ui/theme";

export default function PayslipsScreen() {
  const q = useQuery({ queryKey: ["payroll", "mine"], queryFn: () => api.payroll.mine() });
  const latest = q.data?.items[0];
  return (
    <Page title="Payslips" subtitle="Your pay for each month, once payroll for it is final." onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.items.length > 0 ? (
        <>
          {latest ? (
            <Card style={{ alignItems: "center", gap: 4, paddingVertical: 22, backgroundColor: colors.navyDeep, borderColor: colors.navyDeep }}>
              <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 13 }}>{`Latest take-home, ${monthLabel(latest.month)}`}</Text>
              <Text style={{ color: "#FFFFFF", fontSize: 36, lineHeight: 46, fontWeight: "800", letterSpacing: -1 }}>{money(latest.net)}</Text>
            </Card>
          ) : null}
          {q.data.items.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Payslip for ${monthLabel(p.month)}, take-home ${money(p.net)}`}
              onPress={() => {
                tap();
                router.push({ pathname: "/payslip/[id]", params: { id: p.id } });
              }}
              style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.985 : 1 }] })}
            >
              <Card style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <IconTile name="document-text-outline" />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontWeight: "600", color: colors.navyDeep, fontSize: 16 }}>{monthLabel(p.month)}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{p.held ? "Held, paid next month" : `${p.paidDays} of ${p.monthDays} days paid`}</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  <Text style={{ fontWeight: "700", color: colors.navyDeep, fontSize: 16 }}>{money(p.net)}</Text>
                  <Text style={{ color: colors.subtle, fontSize: 11 }}>take-home</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
              </Card>
            </Pressable>
          ))}
        </>
      ) : (
        <Card>
          <Empty icon="wallet-outline" title="No payslips yet" text="Your payslip appears here when payroll for a month is final." />
        </Card>
      )}
    </Page>
  );
}
