import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import type { MyPolicyDto } from "@peopleos/shared-types";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Card, Empty, ErrorBox, IconTile, Loading, Screen } from "@/ui/kit";
import { Text } from "@/ui/text";
import { colors } from "@/ui/theme";

function meta(p: MyPolicyDto): string {
  return [p.category, p.version ? `Version ${p.version}` : null].filter(Boolean).join(" · ");
}

export default function PoliciesScreen() {
  const q = useQuery({ queryKey: ["policies", "mine"], queryFn: () => api.policies.list() });
  const items = q.data?.items ?? [];
  const pending = items.filter((p) => p.mandatory && !p.accepted).length;
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {pending > 0 ? (
        <Card style={{ backgroundColor: colors.warningSoft, borderColor: colors.warningSoft }}>
          <Body bold>{`You have ${pending} mandatory polic${pending > 1 ? "ies" : "y"} to read and accept.`}</Body>
        </Card>
      ) : null}
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : items.length > 0 ? (
        items.map((p) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.title} onPress={() => router.push({ pathname: "/policies/[id]", params: { id: p.id } })}>
            <Card style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <IconTile name="book-outline" />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={2} style={{ fontWeight: "600", color: colors.navyDeep, fontSize: 15 }}>
                    {p.title}
                  </Text>
                  {meta(p) ? <Body small muted>{meta(p)}</Body> : null}
                </View>
              </View>
              {p.accepted ? <Badge tone="success">Accepted</Badge> : p.mandatory ? <Badge tone="warning">Pending, must read and accept</Badge> : <Badge tone="info">For your information</Badge>}
            </Card>
          </Pressable>
        ))
      ) : (
        <Card>
          <Empty icon="book-outline" title="No policies yet" text="HR has not published any policies yet." />
        </Card>
      )}
    </Screen>
  );
}
