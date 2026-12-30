"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, LogIn, LogOut, MapPin } from "lucide-react";
import { toast } from "sonner";
import type { AttendanceTodayDto } from "@peopleos/shared-types";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { CameraCapture } from "./camera-capture";
import { STATUS_META, hours, longDate, timeIst } from "./format";

/** Asks the browser for a high-accuracy position. Rejects with a sentence a person can act on. */
function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This browser cannot share a location. Use the Oncare mobile app or another browser."));
    navigator.geolocation.getCurrentPosition(resolve, (e) => {
      if (e.code === e.PERMISSION_DENIED) reject(new Error("Location access is blocked. Allow it for this site in your browser settings, then try again."));
      else if (e.code === e.TIMEOUT) reject(new Error("Could not get your location in time. Move to an open area and try again."));
      else reject(new Error("Could not find your location. Turn on GPS or Wi-Fi and try again."));
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  });
}

/** "1 h 59 min" style wait left, from a number of milliseconds. */
function waitText(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
}

/**
 * Punch in / out for yourself. At a centre with a geofence the browser's position is sent with the
 * punch and the server checks the distance; elsewhere no location is asked for.
 */
export function PunchCard({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const today = useQuery({ queryKey: ["attendance", "today"], queryFn: () => api.attendance.today(), refetchInterval: 60_000 });
  // A punch locks the button for two hours; tick once a second only while it is locked.
  const lockedUntil = today.data?.lockedUntil ? Date.parse(today.data.lockedUntil) : 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!lockedUntil || lockedUntil <= Date.now()) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);
  const lockLeft = lockedUntil > now ? lockedUntil - now : 0;

  const punch = useMutation({
    mutationFn: async ({ d, selfie }: { d: AttendanceTodayDto; selfie?: string }) => {
      setError(null);
      if (d.centre?.geofence) {
        const pos = await currentPosition();
        return api.attendance.punch({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy, source: "WEB", selfie });
      }
      return api.attendance.punch({ source: "WEB", selfie });
    },
    onSuccess: (d) => {
      qc.setQueryData(["attendance", "today"], d);
      void qc.invalidateQueries({ queryKey: ["attendance"] });
      const last = d.events[d.events.length - 1];
      toast.success(`Punched ${last?.type === "OUT" ? "out" : "in"} at ${timeIst(last?.at)}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  if (today.isLoading) return <Skeleton className="h-28 w-full" />;
  const d = today.data;
  if (today.isError || !d) return null;
  if (!d.employeeLinked) {
    return compact ? null : (
      <Card>
        <CardContent className="py-5 text-[13px] text-muted">Your login is not linked to an employee record, so there is nothing to punch. Ask HR to link it.</CardContent>
      </Card>
    );
  }

  const status = d.day?.status ? STATUS_META[d.day.status] : null;
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">Today · {longDate(d.date)}</p>
            {status && <Badge tone={status.tone}>{d.day?.open ? "Punched in" : status.label}</Badge>}
            {d.day?.late && <Badge tone="warning">Late by {d.day.lateMinutes} min</Badge>}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5" aria-hidden /> In {timeIst(d.day?.firstIn)} · Out {d.day?.open ? "—" : timeIst(d.day?.lastOut)} · {hours(d.day?.workedMinutes ?? 0)} worked
            </span>
            {d.centre && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-3.5" aria-hidden /> {d.centre.name}
                {d.centre.geofence ? ` · punch within ${d.centre.radiusM} m` : ""}
              </span>
            )}
          </p>
          {!compact && d.events.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2 text-xs text-subtle" aria-label="Today's punches">
              {d.events.map((e) => (
                <li key={e.id} className="rounded-full bg-surface-muted px-2 py-0.5">
                  {e.type === "IN" ? "In" : "Out"} {timeIst(e.at)}
                  {e.distanceM !== null ? ` · ${e.distanceM} m` : ""}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="mt-2 text-[13px] text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1 sm:items-end">
          <Button size="lg" variant={d.nextAction === "IN" ? "primary" : "secondary"} loading={punch.isPending} disabled={lockLeft > 0} onClick={() => (d.centre?.requireSelfie ? setCamera(true) : punch.mutate({ d }))}>
            {d.nextAction === "IN" ? <LogIn /> : <LogOut />} {d.nextAction === "IN" ? "Punch in" : "Punch out"}
          </Button>
          {lockLeft > 0 && <p className="text-xs text-subtle">{`Next punch opens in ${waitText(lockLeft)}`}</p>}
        </div>
      </CardContent>
      {camera && (
        <CameraCapture
          title={d.nextAction === "IN" ? "Selfie to punch in" : "Selfie to punch out"}
          onClose={() => setCamera(false)}
          onCapture={(selfie) => {
            setCamera(false);
            punch.mutate({ d, selfie });
          }}
        />
      )}
    </Card>
  );
}
