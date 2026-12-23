"use client";

import { useQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { Badge, Skeleton } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api";
import { longDate, timeIst } from "./format";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";

/** Every punch of one person on one date, with distance from the centre and the selfie when there is one. */
export function PunchesDialog({ employeeId, name, date, onClose }: { employeeId: string; name: string; date: string; onClose: () => void }) {
  const events = useQuery({ queryKey: ["attendance", "events", employeeId, date], queryFn: () => api.attendance.events(employeeId, date) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Punches</DialogTitle>
          <DialogDescription>
            {name} · {longDate(date)}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {events.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : events.isError ? (
            <p role="alert" className="text-[13px] text-danger">
              {errorMessage(events.error)}
            </p>
          ) : events.data!.items.length === 0 ? (
            <p className="text-[13px] text-muted">No punches on this day.</p>
          ) : (
            <ul className="space-y-3">
              {events.data!.items.map((e) => (
                <li key={e.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
                  {e.hasSelfie ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`${API}/attendance/events/${e.id}/selfie`} alt={`Selfie at ${timeIst(e.at)}`} width={64} height={64} className="size-16 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-xs text-subtle">No photo</span>
                  )}
                  <div className="min-w-0 text-[13px]">
                    <p className="font-medium">
                      {e.type === "IN" ? "In" : "Out"} · {timeIst(e.at)}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-muted">
                      {e.source === "MANUAL" ? <Badge tone="primary">Entered by HR</Badge> : <Badge tone="neutral">{e.source === "MOBILE" ? "Phone" : "Browser"}</Badge>}
                      {e.distanceM !== null && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3.5" aria-hidden /> {e.distanceM} m from the centre
                        </span>
                      )}
                    </p>
                    {e.note && <p className="mt-0.5 text-xs text-subtle">{e.note}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
