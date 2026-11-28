"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Press-and-hold to confirm. Used for actions that must not happen by an accidental tap with
 * gloves on a bumpy road (skip a stop, end the ride). Keyboard: hold Space/Enter.
 */
export function HoldButton({
  onConfirm,
  children,
  holdMs = 900,
  className,
  label,
}: {
  onConfirm: () => void;
  children: ReactNode;
  holdMs?: number;
  className?: string;
  label: string;
}) {
  const [progress, setProgress] = useState(0);
  const start = useRef<number | null>(null);
  const raf = useRef<number | null>(null);

  const stop = () => {
    start.current = null;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
    setProgress(0);
  };
  const begin = () => {
    if (start.current != null) return;
    start.current = performance.now();
    const step = () => {
      if (start.current == null) return;
      const p = Math.min(1, (performance.now() - start.current) / holdMs);
      setProgress(p);
      if (p >= 1) {
        stop();
        onConfirm();
      } else raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  useEffect(() => stop, []);

  return (
    <button
      type="button"
      aria-label={`${label} (press and hold)`}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), begin())}
      onKeyUp={stop}
      onContextMenu={(e) => e.preventDefault()}
      className={cn("relative overflow-hidden select-none", className)}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-current opacity-20" style={{ width: `${progress * 100}%` }} />
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
