import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { AttendanceDayDto, PunchPlaceDto } from "@peopleos/shared-types";
import { clock, minutesText, monthLabel, shiftMonth, todayIst } from "@/lib/format";
import { tap } from "@/lib/haptics";
import { api, errorMessage } from "@/lib/session";
import { Badge, Card, Empty, ErrorBox, Loading, Screen } from "@/ui/kit";
import { Text } from "@/ui/text";
import { colors, radius, shadow } from "@/ui/theme";

const LABEL: Record<string, { label: string; tone: "success" | "danger" | "info" | "warning" | "neutral" }> = {
  PRESENT: { label: "Present", tone: "success" },
  HALF_DAY: { label: "Half day", tone: "warning" },
  ABSENT: { label: "Absent", tone: "danger" },
  WEEKLY_OFF: { label: "Weekly off", tone: "neutral" },
  HOLIDAY: { label: "Holiday", tone: "info" },
  LEAVE: { label: "Leave", tone: "info" },
};
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SUMMARY: { key: "present" | "halfDay" | "absent" | "leave" | "late"; label: string; fg: string; bg: string }[] = [
  { key: "present", label: "Present", fg: colors.success, bg: colors.successSoft },
  { key: "halfDay", label: "Half days", fg: colors.warning, bg: colors.warningSoft },
  { key: "absent", label: "Absent", fg: colors.danger, bg: colors.dangerSoft },
  { key: "leave", label: "Leave", fg: colors.info, bg: colors.infoSoft },
  { key: "late", label: "Late", fg: colors.primary, bg: colors.lavender },
];

function Arrow({ name, disabled, onPress, label }: { name: "chevron-back" | "chevron-forward"; disabled?: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.35 : pressed ? 0.7 : 1 })}
    >
      <Ionicons name={name} size={20} color={colors.primary} />
    </Pressable>
  );
}

function placeText(p: PunchPlaceDto | null | undefined): string | null {
  if (!p) return null;
  return p.label ?? `${p.latitude?.toFixed(4)}, ${p.longitude?.toFixed(4)}`;
}

/** One line: an arrow, the time, and where it was. The place shortens with an ellipsis instead of wrapping. */
function PunchLine({ kind, at, place, open }: { kind: "in" | "out"; at: string | null; place: string | null; open?: boolean }) {
  const tone = kind === "in" ? colors.success : colors.danger;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Ionicons name={kind === "in" ? "arrow-down-circle" : "arrow-up-circle"} size={16} color={tone} />
      <Text style={{ fontSize: 13, fontWeight: "600", color: colors.navyDeep, minWidth: 76 }}>{at ? clock(at) : open ? "still in" : "-"}</Text>
      {place ? (
        <>
          <Ionicons name="location-outline" size={13} color={colors.subtle} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: colors.muted }}>
            {place}
          </Text>
        </>
      ) : null}
    </View>
  );
}

function DayCard({ d }: { d: AttendanceDayDto }) {
  const l = d.status ? LABEL[d.status] : undefined;
  const dt = new Date(`${d.date}T00:00:00Z`);
  const hasPunch = !!d.firstIn;
  const manual = d.source === "MANUAL";
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingVertical: 10, paddingHorizontal: 12, ...shadow }}>
      <View style={{ width: 44, height: 50, borderRadius: radius.md, backgroundColor: colors.lavender, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 18, fontWeight: "800", color: colors.navyDeep, lineHeight: 22 }}>{dt.getUTCDate()}</Text>
        <Text style={{ fontSize: 11, color: colors.primary, fontWeight: "600" }}>{WEEKDAY[dt.getUTCDay()]}</Text>
      </View>
      <View style={{ flex: 1, gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          {l ? <Badge tone={l.tone}>{d.label && d.status !== "PRESENT" ? d.label : l.label}</Badge> : <View />}
          {hasPunch ? (
            <Text style={{ fontSize: 12, color: colors.muted, fontWeight: "500" }}>
              {minutesText(d.workedMinutes)}
              {d.late ? ` · late ${d.lateMinutes} m` : ""}
            </Text>
          ) : null}
        </View>
        {hasPunch ? (
          <>
            <PunchLine kind="in" at={d.firstIn} place={manual ? "Added by HR" : placeText(d.inPlace)} />
            <PunchLine kind="out" at={d.lastOut} open={d.open} place={manual ? null : placeText(d.outPlace)} />
          </>
        ) : null}
      </View>
    </View>
  );
}
export default function AttendanceScreen() {
  const current = todayIst().slice(0, 7);
  const [month, setMonth] = useState(current);
  const q = useQuery({ queryKey: ["attendance", "month", month], queryFn: () => api.attendance.me({ month }), placeholderData: (p) => p });
  const s = q.data?.summary;
  const days = q.data?.days.filter((d) => d.status !== null).reverse() ?? [];
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Arrow name="chevron-back" label="Earlier month" onPress={() => setMonth(shiftMonth(month, -1))} />
        <Text style={{ fontWeight: "700", color: colors.navyDeep, fontSize: 18 }}>{monthLabel(month)}</Text>
        <Arrow name="chevron-forward" label="Later month" disabled={month >= current} onPress={() => setMonth(shiftMonth(month, 1))} />
      </View>
      {s ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {SUMMARY.map((t) => (
            <View key={t.key} style={{ width: "31.4%", backgroundColor: t.bg, borderRadius: radius.md, padding: 12, gap: 2 }}>
              <Text style={{ fontSize: 24, fontWeight: "800", color: t.fg }}>{s[t.key]}</Text>
              <Text style={{ fontSize: 12, color: t.fg, fontWeight: "500" }}>{t.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : days.length === 0 ? (
        <Card>
          <Empty icon="calendar-outline" title="No attendance yet" text="Days you punch in show up here." />
        </Card>
      ) : (
        <View style={{ gap: 10 }}>
          {days.map((d) => (
            <DayCard key={d.date} d={d} />
          ))}
        </View>
      )}
    </Screen>
  );
}
