import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { clock, longDate, minutesText, monthLabel, shiftMonth, todayIst } from "@/lib/format";
import { api, errorMessage } from "@/lib/session";
import { Badge, Body, Button, Card, ErrorBox, Loading, Screen } from "@/ui/kit";
import { colors } from "@/ui/theme";

const LABEL: Record<string, { label: string; tone: "success" | "danger" | "info" | "warning" | "neutral" }> = {
  PRESENT: { label: "Present", tone: "success" },
  HALF_DAY: { label: "Half day", tone: "warning" },
  ABSENT: { label: "Absent", tone: "danger" },
  WEEKLY_OFF: { label: "Weekly off", tone: "neutral" },
  HOLIDAY: { label: "Holiday", tone: "info" },
  LEAVE: { label: "Leave", tone: "info" },
};

export default function AttendanceScreen() {
  const current = todayIst().slice(0, 7);
  const [month, setMonth] = useState(current);
  const q = useQuery({ queryKey: ["attendance", "month", month], queryFn: () => api.attendance.me({ month }), placeholderData: (p) => p });
  const s = q.data?.summary;
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Button title="Earlier" variant="secondary" small onPress={() => setMonth(shiftMonth(month, -1))} />
        <Text style={{ fontWeight: "700", color: colors.text, fontSize: 16 }}>{monthLabel(month)}</Text>
        <Button title="Later" variant="secondary" small disabled={month >= current} onPress={() => setMonth(shiftMonth(month, 1))} />
      </View>
      {s ? (
        <Card style={{ flexDirection: "row", flexWrap: "wrap", gap: 18 }}>
          {([["Present", s.present], ["Half days", s.halfDay], ["Absent", s.absent], ["Leave", s.leave], ["Late", s.late]] as [string, number][]).map(([k, v]) => (
            <View key={k}>
              <Text style={{ fontSize: 22, fontWeight: "700", color: colors.text }}>{v}</Text>
              <Body muted small>{k}</Body>
            </View>
          ))}
        </Card>
      ) : null}
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          {q.data?.days
            .filter((d) => d.status !== null)
            .reverse()
            .map((d) => {
              const l = d.status ? LABEL[d.status] : undefined;
              return (
                <View key={d.date} style={{ paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border, gap: 2 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: "600" }}>{longDate(d.date)}</Text>
                    {l ? <Badge tone={l.tone}>{d.label && d.status !== "PRESENT" ? d.label : l.label}</Badge> : null}
                  </View>
                  {d.firstIn ? (
                    <Body muted small>
                      {`${clock(d.firstIn)} to ${d.open ? "still in" : clock(d.lastOut)} · ${minutesText(d.workedMinutes)}${d.late ? ` · late ${d.lateMinutes} min` : ""}`}
                    </Body>
                  ) : null}
                </View>
              );
            })}
        </Card>
      )}
    </Screen>
  );
}
