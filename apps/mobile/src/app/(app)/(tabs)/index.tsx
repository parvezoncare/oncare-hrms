import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { useAuth } from "@/lib/auth";
import { clock, longDate, minutesText } from "@/lib/format";
import { currentPosition, takeSelfie } from "@/lib/punch";
import { api, errorMessage } from "@/lib/session";
import { Avatar, Badge, Body, Button, Card, Empty, ErrorBox, Hero, Loading, Row, Screen, SectionLabel } from "@/ui/kit";
import { colors } from "@/ui/theme";

const STATUS_LABEL: Record<string, string> = { PRESENT: "Present", HALF_DAY: "Half day", ABSENT: "Absent", WEEKLY_OFF: "Weekly off", HOLIDAY: "Holiday", LEAVE: "On leave" };

export default function HomeScreen() {
  const { user, can } = useAuth();
  const qc = useQueryClient();
  const today = useQuery({ queryKey: ["attendance", "today"], queryFn: () => api.attendance.today(), enabled: can("attendance:punch") });
  const [problem, setProblem] = useState<string | null>(null);
  const t = today.data;

  const punch = useMutation({
    mutationFn: async () => {
      setProblem(null);
      const centre = t?.centre;
      const body: { latitude?: number; longitude?: number; accuracy?: number | null; selfie?: string; source: "MOBILE" } = { source: "MOBILE" };
      // Only ask for what this centre needs: where you are, and a selfie.
      if (centre?.geofence) Object.assign(body, await currentPosition());
      if (centre?.requireSelfie) body.selfie = await takeSelfie();
      return api.attendance.punch(body);
    },
    onSuccess: (r) => {
      qc.setQueryData(["attendance", "today"], r);
      void qc.invalidateQueries({ queryKey: ["attendance", "month"] });
    },
    onError: (e) => setProblem(errorMessage(e)),
  });

  const first = user?.displayName.split(" ")[0] ?? "";
  return (
    <Screen onRefresh={() => void today.refetch()} refreshing={today.isRefetching}>
      <Hero>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ borderWidth: 2, borderColor: "rgba(255,255,255,0.6)", borderRadius: 30 }}>
            <Avatar name={user?.displayName ?? "?"} size={52} />
          </View>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 13 }}>{longDate(t?.date)}</Text>
            <Text style={{ color: "#FFFFFF", fontSize: 24, fontWeight: "800", letterSpacing: -0.3 }}>{first ? `Hello, ${first}` : "Hello"}</Text>
          </View>
        </View>
      </Hero>

      {!can("attendance:punch") ? (
        <Card>
          <Empty title="Punching is not set up for you" text="Your login does not include attendance." />
        </Card>
      ) : today.isLoading ? (
        <Loading />
      ) : today.isError ? (
        <ErrorBox message={errorMessage(today.error)} onRetry={() => void today.refetch()} />
      ) : t && !t.employeeLinked ? (
        <Card>
          <Empty title="No employee record" text="Your login is not linked to an employee record yet. Ask HR." />
        </Card>
      ) : t ? (
        <Card style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ fontSize: 13, color: colors.muted }}>{t.centre ? `${t.centre.name}, ${clock(`2000-01-01T${t.centre.workStart}:00+05:30`)} to ${clock(`2000-01-01T${t.centre.workEnd}:00+05:30`)}` : "No centre"}</Text>
            {t.day?.status ? <Badge tone={t.day.status === "PRESENT" ? "success" : t.day.status === "ABSENT" ? "danger" : "info"}>{STATUS_LABEL[t.day.status] ?? t.day.status}</Badge> : null}
          </View>
          <View style={{ flexDirection: "row", gap: 24 }}>
            <View>
              <Text style={{ fontSize: 12, color: colors.subtle }}>First in</Text>
              <Text style={{ fontSize: 22, fontWeight: "800", color: colors.navyDeep }}>{clock(t.day?.firstIn)}</Text>
            </View>
            <View>
              <Text style={{ fontSize: 12, color: colors.subtle }}>Last out</Text>
              <Text style={{ fontSize: 22, fontWeight: "800", color: colors.navyDeep }}>{clock(t.day?.lastOut)}</Text>
            </View>
            <View>
              <Text style={{ fontSize: 12, color: colors.subtle }}>Worked</Text>
              <Text style={{ fontSize: 22, fontWeight: "800", color: colors.navyDeep }}>{minutesText(t.day?.workedMinutes ?? 0)}</Text>
            </View>
          </View>
          <Button title={t.nextAction === "IN" ? "Punch in" : "Punch out"} onPress={() => punch.mutate()} loading={punch.isPending} />
          {t.centre?.geofence || t.centre?.requireSelfie ? (
            <Body muted small>
              {[t.centre.geofence ? `You must be within ${t.centre.radiusM} m of the centre` : null, t.centre.requireSelfie ? "a selfie is taken" : null].filter(Boolean).join(", ")}.
            </Body>
          ) : null}
          {problem ? <ErrorBox message={problem} /> : null}
        </Card>
      ) : null}

      {t && t.events.length > 0 ? (
        <>
          <SectionLabel>Today</SectionLabel>
          <Card style={{ gap: 0 }}>
            {t.events.map((e) => (
              <View key={e.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 10 }}>
                <Text style={{ color: colors.text, fontWeight: "600" }}>{e.type === "IN" ? "In" : "Out"}</Text>
                <Text style={{ color: colors.muted }}>
                  {clock(e.at)}
                  {e.withinGeofence === false ? "  (away from centre)" : ""}
                </Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionLabel>Quick links</SectionLabel>
      <Card style={{ paddingVertical: 4 }}>
        <Row icon="calendar-outline" label="My attendance this month" onPress={() => router.push("/attendance")} />
        {can("leave:apply") ? <Row icon="airplane-outline" label="Apply for leave" onPress={() => router.push("/leave-apply")} /> : null}
        <Row icon="chatbubble-ellipses-outline" label="Raise a helpdesk ticket" onPress={() => router.push("/helpdesk/new")} />
      </Card>
    </Screen>
  );
}
