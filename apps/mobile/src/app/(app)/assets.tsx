import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, View } from "react-native";
import { Text } from "@/ui/text";
import { dateTime } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, Empty, ErrorBox, IconTile, Loading, Screen } from "@/ui/kit";
import { colors } from "@/ui/theme";

export default function AssetsScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assets", "mine"], queryFn: () => api.assets.mine() });
  const ack = useMutation({
    mutationFn: (id: string) => api.assets.acknowledge(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["assets"] }),
    onError: (e) => Alert.alert("Could not confirm", errorMessage(e)),
  });
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Body muted>What the organisation has given you. Confirm each one when you receive it, and hand it back when you leave.</Body>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.items.length > 0 ? (
        q.data.items.map((a) => (
          <Card key={a.id} style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <IconTile name="laptop-outline" />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: "700", color: colors.navyDeep, fontSize: 15 }}>{a.name}</Text>
                <Body muted small>{[a.assetTag, a.serialNumber].filter(Boolean).join(" · ")}</Body>
              </View>
              {a.acknowledgedAt ? <Badge tone="success">Received</Badge> : <Badge tone="warning">To confirm</Badge>}
            </View>
            {a.assignedAt ? <Body small muted>{`Given ${dateTime(a.assignedAt)}`}</Body> : null}
            {!a.acknowledgedAt ? <Button title="I have received it" small loading={ack.isPending && ack.variables === a.id} onPress={() => ack.mutate(a.id)} /> : null}
          </Card>
        ))
      ) : (
        <Card>
          <Empty icon="laptop-outline" title="Nothing assigned to you" text="Laptops, phones, ID cards and uniforms given to you show up here." />
        </Card>
      )}
    </Screen>
  );
}
