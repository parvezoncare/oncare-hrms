import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { addDays, isDate, longDate, num, todayIst } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Body, Button, Card, Choice, ErrorBox, Field, Loading, Screen } from "@/ui/kit";
import { colors } from "@/ui/theme";

/** A date typed as YYYY-MM-DD, with buttons to move it a day at a time. */
function DateInput({ label, value, onChange, min }: { label: string; value: string; onChange: (v: string) => void; min?: string }) {
  const ok = isDate(value);
  const step = (n: number) => {
    const next = addDays(ok ? value : todayIst(), n);
    if (!min || next >= min) onChange(next);
  };
  return (
    <View style={{ gap: 6 }}>
      <Field label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} error={value && !ok ? "Use the format YYYY-MM-DD" : null} hint={ok ? longDate(value) : undefined} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        {[
          ["Previous day", -1],
          ["Next day", 1],
        ].map(([t, n]) => (
          <Pressable key={String(t)} accessibilityRole="button" accessibilityLabel={`${label}: ${t}`} onPress={() => step(n as number)} style={{ borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.surface }}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "600" }}>{String(t)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function LeaveApplyScreen() {
  const qc = useQueryClient();
  const balances = useQuery({ queryKey: ["leave", "balances"], queryFn: () => api.leave.myBalances() });
  const types = (balances.data?.items ?? []).filter((b) => b.leaveType.kind !== "COMP_OFF");
  const [typeId, setTypeId] = useState("");
  const [from, setFrom] = useState(todayIst());
  const [to, setTo] = useState(todayIst());
  const [half, setHalf] = useState<"" | "FIRST" | "SECOND">("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const chosen = types.find((t) => t.leaveType.id === (typeId || types[0]?.leaveType.id));
  const single = isDate(from) && from === to;

  const send = useMutation({
    mutationFn: () => {
      if (!chosen) throw new Error("Choose a leave type.");
      if (!isDate(from) || !isDate(to)) throw new Error("Enter both dates as YYYY-MM-DD.");
      if (to < from) throw new Error("The last day cannot be before the first day.");
      if (!reason.trim()) throw new Error("Write a reason for your manager.");
      return api.leave.apply({ leaveTypeId: chosen.leaveType.id, fromDate: from, toDate: to, halfDay: single && chosen.leaveType.allowHalfDay ? half : "", reason: reason.trim() });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["leave"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      router.back();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Screen keyboard>
      {balances.isLoading ? (
        <Loading />
      ) : balances.isError ? (
        <ErrorBox message={errorMessage(balances.error)} onRetry={() => void balances.refetch()} />
      ) : (
        <Card style={{ gap: 16 }}>
          <Choice label="Leave type" value={chosen?.leaveType.id ?? ""} options={types.map((t) => ({ value: t.leaveType.id, label: t.leaveType.name }))} onChange={setTypeId} />
          {chosen && !chosen.leaveType.unlimited ? <Body muted small>{`${num(chosen.available ?? 0)} day(s) available`}</Body> : null}
          <DateInput label="From" value={from} onChange={(v) => { setFrom(v); if (!isDate(to) || to < v) setTo(v); }} />
          <DateInput label="To" value={to} onChange={setTo} min={from} />
          {single && chosen?.leaveType.allowHalfDay ? (
            <Choice label="Part of the day" value={half} options={[{ value: "", label: "Full day" }, { value: "FIRST", label: "First half" }, { value: "SECOND", label: "Second half" }]} onChange={setHalf} />
          ) : null}
          <Field label="Reason" value={reason} onChangeText={setReason} multiline numberOfLines={3} style={{ minHeight: 84, textAlignVertical: "top" }} />
          {error ? <ErrorBox message={error} /> : null}
          <Button title="Send request" onPress={() => { setError(null); send.mutate(); }} loading={send.isPending} />
        </Card>
      )}
    </Screen>
  );
}
