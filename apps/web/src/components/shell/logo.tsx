import Link from "next/link";

/**
 * Official Oncare logo, taken from oncarecancer.com (public/brand). It is purple and navy on
 * transparent, so it is always shown on a white surface.
 */
export function BrandLogo({ height = 36, className }: { height?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/logo_new-h96.webp"
      alt="Oncare Cancer Care Centre"
      height={height}
      width={Math.round(height * (810 / 227))}
      style={{ height, width: "auto" }}
      className={className}
    />
  );
}

/** `onDark` puts the logo on a white tile so it stays legible on the purple sidebar. */
export function Logo({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link href="/" className={onDark ? "flex items-center rounded-xl bg-white px-3 py-1.5 shadow-sm" : "flex items-center"} aria-label="Oncare home">
      <BrandLogo height={onDark ? 30 : 34} />
    </Link>
  );
}
