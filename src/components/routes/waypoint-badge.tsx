import { cn } from "@/lib/utils";

type WpType = "START" | "VIA" | "STOP" | "DESTINATION";

/**
 * VIA and STOP must be distinguishable without color: VIA is a hollow diamond,
 * STOP a filled pin-like square; START/DESTINATION are round.
 */
export function WaypointGlyph({ type, className }: { type: WpType; className?: string }) {
  switch (type) {
    case "VIA":
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-4", className)}>
          <rect x="3.5" y="3.5" width="9" height="9" rx="1" transform="rotate(45 8 8)" fill="none" strokeWidth="2.2" className="stroke-via" />
        </svg>
      );
    case "STOP":
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-4", className)}>
          <rect x="1.5" y="1.5" width="13" height="13" rx="3.5" className="fill-stop" />
          <rect x="5.5" y="5.5" width="5" height="5" rx="1" className="fill-stop-foreground" />
        </svg>
      );
    case "START":
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-4", className)}>
          <circle cx="8" cy="8" r="5.5" fill="none" strokeWidth="2.5" className="stroke-foreground" />
        </svg>
      );
    case "DESTINATION":
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-4", className)}>
          <circle cx="8" cy="8" r="6.5" className="fill-primary" />
          <circle cx="8" cy="8" r="2.5" className="fill-primary-foreground" />
        </svg>
      );
  }
}

const LABEL: Record<WpType, string> = { START: "Start", VIA: "Via", STOP: "Stop", DESTINATION: "Destination" };

export function WaypointTypeBadge({ type }: { type: WpType }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold tracking-wide uppercase",
        type === "VIA" && "border-via/40 text-via",
        type === "STOP" && "border-stop/50 bg-stop/10 text-stop",
        (type === "START" || type === "DESTINATION") && "border-border text-muted-foreground",
      )}
    >
      <WaypointGlyph type={type} className="size-3" />
      {LABEL[type]}
    </span>
  );
}
