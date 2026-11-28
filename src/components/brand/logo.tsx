import { cn } from "@/lib/utils";

/** Brand mark: a twisty road with one pass-through point and one stop. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M6 25.5c6 0 4.5-7.5 10-7.5s4.5-7.5 10-7.5"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
      <circle cx="16" cy="18" r="2.6" strokeWidth="1.8" className="fill-primary stroke-primary-foreground" />
      <circle cx="26" cy="10.5" r="4" className="fill-primary-foreground" />
      <circle cx="26" cy="10.5" r="1.5" className="fill-primary" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-primary-foreground", className)}>
      <LogoMark />
      <span className="font-display text-xl font-bold tracking-wide text-foreground uppercase">
        Moto<span className="text-primary-ink">Ride</span>
      </span>
    </span>
  );
}
