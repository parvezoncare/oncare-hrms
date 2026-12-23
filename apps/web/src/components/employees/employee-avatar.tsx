import { cn, initials } from "@/lib/utils";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";

/**
 * The employee's picture, or their initials when there is none. The picture comes from an
 * authorised API endpoint (the session cookie goes with the request), so a plain img is used:
 * Next's image optimizer cannot fetch images that need authentication.
 */
export function EmployeeAvatar({ id, name, hasPhoto, className, version }: { id: string; name: string; hasPhoto: boolean; className?: string; version?: number }) {
  const box = cn("flex shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary", className ?? "size-9");
  if (!hasPhoto) return <span className={box}>{initials(name)}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`${API}/employees/${id}/photo${version ? `?v=${version}` : ""}`} alt="" loading="lazy" className={cn(box, "object-cover")} />;
}