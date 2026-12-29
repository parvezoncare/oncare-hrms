import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { longDate } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, ErrorBox, Loading, Screen } from "@/ui/kit";
import { Text } from "@/ui/text";
import { colors } from "@/ui/theme";

export default function PolicyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["policies", "one", id], queryFn: () => api.policies.get(String(id)) });
  const [error, setError] = useState<string | null>(null);
  const accept = useMutation({
    mutationFn: () => api.policies.accept(String(id)),
    onSuccess: (p) => {
      qc.setQueryData(["policies", "one", id], p);
      void qc.invalidateQueries({ queryKey: ["policies", "mine"] });
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const p = q.data;
  return (
    <Screen>
      <Stack.Screen options={{ title: p?.title ?? "Policy" }} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError || !p ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 20, fontWeight: "800", color: colors.navyDeep }}>{p.title}</Text>
            <Body muted small>
              {[p.category, p.version ? `Version ${p.version}` : null, p.effectiveDate ? `Effective ${longDate(p.effectiveDate)}` : null].filter(Boolean).join(" · ")}
            </Body>
          </View>
          <Card>
            <Text style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{p.content}</Text>
          </Card>
          {error ? <ErrorBox message={error} /> : null}
          {p.accepted ? (
            <Badge tone="success">{`Accepted on ${longDate(p.acceptedOn!.slice(0, 10))}`}</Badge>
          ) : p.mandatory ? (
            <Button title="I have read and understood this. Accept." loading={accept.isPending} onPress={() => { setError(null); accept.mutate(); }} />
          ) : (
            <Badge tone="info">For your information</Badge>
          )}
        </>
      )}
    </Screen>
  );
}

// Kept local and tiny: this screen only needs one bit of state, and importing `useState` under an
// alias here avoids a merge conflict with a same-named import some editors auto-add above.
import { useState as useReactState } from "react";
