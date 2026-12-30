import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useAuth } from "@/lib/auth";
import { clock, greeting, istClock, longDate, minutesText } from "@/lib/format";
import { success, tap } from "@/lib/haptics";
import { currentPosition, takeSelfie } from "@/lib/punch";
import { api, errorMessage } from "@/lib/session";
import { NotificationBell } from "@/ui/header";
import { ActionTile, Avatar, Badge, Card, Empty, ErrorBox, LogoTile, Page, SectionLabel, Skeleton, Stat } from "@/ui/kit";
import { Text } from "@/ui/text";
import { buttonGradient, colors, dangerGradient, radius, shadowFloat } from "@/ui/theme";

const STATUS_LABEL: Record<string, string> = { PRESENT: "Present", HALF_DAY: "Half day", ABSENT: "Absent", WEEKLY_OFF: "Weekly off", HOLIDAY: "Holiday", LEAVE: "On leave" };

/** The current time, refreshed on an interval. */
function useNow(everyMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** The big clock face. It ticks every second on its own, so the rest of the screen does not redraw. */
function LiveClock() {
  const ist = istClock(useNow(1_000));
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
      <Text style={{ fontSize: 58, lineHeight: 66, fontWeight: "800", color: colors.navyDeep, letterSpacing: -2 }}>{ist.time}</Text>
      <View style={{ marginBottom: 13, gap: 0 }}>
        <Text style={{ fontSize: 22, lineHeight: 26, fontWeight: "700", color: colors.primary, fontVariant: ["tabular-nums"] }}>{`:${ist.seconds}`}</Text>
        <Text style={{ fontSize: 14, lineHeight: 17, fontWeight: "600", color: colors.subtle }}>{ist.meridiem}</Text>
      </View>
    </View>
  );
}

function PunchButton({ out, loading, lockedMs, onPress }: { out: boolean; loading: boolean; lockedMs: number; onPress: () => void }) {
  const g = out ? dangerGradient : buttonGradient;
  const locked = lockedMs > 0;
  const mins = Math.max(1, Math.ceil(lockedMs / 60_000));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={out ? "Punch out" : "Punch in"}
      accessibilityState={{ busy: loading, disabled: loading || locked }}
      disabled={loading || locked}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ borderRadius: radius.lg, overflow: "hidden", opacity: locked ? 0.55 : 1, transform: [{ scale: pressed ? 0.98 : 1 }], ...shadowFloat, shadowColor: out ? colors.danger : colors.primary, shadowOpacity: 0.32 })}
    >
      <LinearGradient {...g} style={{ height: 64, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 }}>
        {loading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Ionicons name={out ? "log-out-outline" : "finger-print"} size={26} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "700", letterSpacing: 0.2 }}>{locked ? `Opens in ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`}` : out ? "Punch out" : "Punch in"}</Text>
          </>
        )}
      </LinearGradient>
    </Pressable>
  );
}

export default function HomeScreen() {
  const { user, can } = useAuth();
  const qc = useQueryClient();
  const now = useNow();
  const today = useQuery({ queryKey: ["attendance", "today"], queryFn: () => api.attendance.today(), enabled: can("attendance:punch") });
  const [problem, setProblem] = useState<string | null>(null);
  const t = today.data;
  const punch = useMutation({
    mutationFn: async () => {
      setProblem(null);
      const centre = t?.centre;
      const body: { latitude?: number; longitude?: number; accuracy?: number | null; place?: string | null; selfie?: string; source: "MOBILE" } = { source: "MOBILE" };
      // A punch from the app always carries where you are, so the history can show the place.
      // A selfie is taken only where the centre asks for one.
      Object.assign(body, await currentPosition());
      if (centre?.requireSelfie) body.selfie = await takeSelfie();
      return api.attendance.punch(body);
    },
    onSuccess: (r) => {
      success();
      qc.setQueryData(["attendance", "today"], r);
      void qc.invalidateQueries({ queryKey: ["attendance", "month"] });
    },
    onError: (e) => setProblem(errorMessage(e)),
  });
  const first = user?.displayName.split(" ")[0] ?? "";
  const ist = istClock(now);
  const hhmm = /^\d{2}:\d{2}$/;
  const shift = t?.centre && hhmm.test(t.centre.workStart) && hhmm.test(t.centre.workEnd) ? `${clock(`2000-01-01T${t.centre.workStart}:00+05:30`)} to ${clock(`2000-01-01T${t.centre.workEnd}:00+05:30`)}` : null;

  const hero = (
    <View style={{ gap: 22 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <LogoTile height={24} />
        <NotificationBell />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ borderWidth: 2, borderColor: "rgba(255,255,255,0.55)", borderRadius: 32, padding: 2 }}>
          <Avatar name={user?.displayName ?? "?"} size={54} />
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: "rgba(255,255,255,0.78)", fontSize: 14 }}>{greeting(ist.hour)}</Text>
          <Text numberOfLines={1} style={{ color: "#FFFFFF", fontSize: 28, fontWeight: "800", letterSpacing: -0.5 }}>
            {first || "Welcome"}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <Page hero={hero} onRefresh={() => void today.refetch()} refreshing={today.isRefetching}>
      {!can("attendance:punch") ? (
        <Card>
          <Empty icon="lock-closed-outline" title="Punching is not set up for you" text="Your login does not include attendance." />
        </Card>
      ) : today.isLoading ? (
        <Card style={{ gap: 16, padding: 20 }}>
          <Skeleton height={14} width="50%" />
          <Skeleton height={54} width="60%" radius={12} />
          <Skeleton height={64} radius={20} />
        </Card>
      ) : today.isError ? (
        <ErrorBox message={errorMessage(today.error)} onRetry={() => void today.refetch()} />
      ) : t && !t.employeeLinked ? (
        <Card>
          <Empty icon="person-circle-outline" title="No employee record" text="Your login is not linked to an employee record yet. Ask HR." />
        </Card>
      ) : t ? (
        <Card style={{ gap: 18, padding: 20 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
              <Ionicons name="location" size={15} color={colors.primary} />
              <Text numberOfLines={1} style={{ fontSize: 13, color: colors.muted, fontWeight: "500", flexShrink: 1 }}>
                {t.centre ? t.centre.name : "No centre"}
              </Text>
            </View>
            {t.day?.status ? <Badge tone={t.day.status === "PRESENT" ? "success" : t.day.status === "ABSENT" ? "danger" : "info"}>{STATUS_LABEL[t.day.status] ?? t.day.status}</Badge> : null}
          </View>

          <View style={{ alignItems: "center", gap: 2 }}>
            <LiveClock />
            <Text style={{ fontSize: 13, color: colors.muted }}>{longDate(t.date)}</Text>
            {shift ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, backgroundColor: colors.lavender, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 }}>
                <Ionicons name="time-outline" size={14} color={colors.primary} />
                <Text style={{ fontSize: 12, color: colors.primary, fontWeight: "600" }}>{`Shift ${shift}`}</Text>
              </View>
            ) : null}
          </View>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat icon="log-in-outline" label="First in" value={clock(t.day?.firstIn)} />
            <Stat icon="log-out-outline" label="Last out" value={clock(t.day?.lastOut)} />
            <Stat icon="hourglass-outline" label="Worked" value={minutesText(t.day?.workedMinutes ?? 0)} />
          </View>

          <PunchButton out={t.nextAction !== "IN"} loading={punch.isPending} lockedMs={t.lockedUntil ? Math.max(0, Date.parse(t.lockedUntil) - now.getTime()) : 0} onPress={() => punch.mutate()} />
          {t.centre ? (
            <Text style={{ fontSize: 12, color: colors.subtle, textAlign: "center", lineHeight: 17 }}>
              {[t.centre.geofence && Number.isFinite(t.centre.radiusM) ? `You must be within ${t.centre.radiusM} m of the centre` : "Your location is saved with each punch", t.centre.requireSelfie ? "a selfie is taken" : null].filter(Boolean).join(", ")}.
            </Text>
          ) : null}
          {problem ? <ErrorBox message={problem} /> : null}
        </Card>
      ) : null}

      {t && t.events.length > 0 ? (
        <>
          <SectionLabel>Today</SectionLabel>
          <Card style={{ gap: 0, paddingVertical: 8 }}>
            {t.events.map((e, i) => (
              <View key={e.id} style={{ flexDirection: "row", alignItems: "stretch", gap: 14 }}>
                <View style={{ alignItems: "center", width: 22 }}>
                  <View style={{ width: 1.5, flex: 1, backgroundColor: i === 0 ? "transparent" : colors.border }} />
                  <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: e.type === "IN" ? colors.successSoft : colors.dangerSoft }}>
                    <Ionicons name={e.type === "IN" ? "arrow-down" : "arrow-up"} size={12} color={e.type === "IN" ? colors.success : colors.danger} />
                  </View>
                  <View style={{ width: 1.5, flex: 1, backgroundColor: i === t.events.length - 1 ? "transparent" : colors.border }} />
                </View>
                <View style={{ flex: 1, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14 }}>
                  <View style={{ gap: 2 }}>
                    <Text style={{ color: colors.navyDeep, fontWeight: "600", fontSize: 15 }}>{e.type === "IN" ? "Punched in" : "Punched out"}</Text>
                    {e.withinGeofence === false ? <Text style={{ color: colors.warning, fontSize: 12 }}>Away from centre</Text> : e.placeName ? <Text numberOfLines={1} style={{ color: colors.subtle, fontSize: 12 }}>{e.placeName}</Text> : null}
                  </View>
                  <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "500" }}>{clock(e.at)}</Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionLabel>Quick actions</SectionLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 }}>
        {can("leave:apply") ? <ActionTile icon="airplane-outline" label="Apply for leave" hint="Request time off" onPress={() => router.push("/leave-apply")} /> : null}
        {can("payroll:view") ? <ActionTile icon="wallet-outline" label="Payslips" hint="Your pay, month by month" onPress={() => router.navigate("/payslips")} /> : null}
        <ActionTile icon="calendar-outline" label="Attendance" hint="This month at a glance" onPress={() => router.push("/attendance")} />
        <ActionTile icon="chatbubble-ellipses-outline" label="Helpdesk" hint="Raise a ticket" onPress={() => router.push("/helpdesk/new")} />
      </View>
    </Page>
  );
}
