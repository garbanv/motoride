"use client";

import { useEffect, useEffectEvent, useId, useState } from "react";
import { Loader2Icon, MapPinIcon, SearchIcon, XIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export type Place = { id: string; name: string; context: string; lng: number; lat: number; kind: string };

/** Address / place search with debounced autocomplete, biased to `near`. Accessible combobox. */
export function PlaceSearch({
  near,
  onPick,
  placeholder = "Search a place or address",
  autoFocus,
}: {
  near?: { lng: number; lat: number } | null;
  onPick: (p: Place) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const listId = useId();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const getNear = useEffectEvent(() => near);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      queueMicrotask(() => setResults([]));
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const n = getNear();
        const params = new URLSearchParams({ q: term, ...(n ? { lng: String(n.lng), lat: String(n.lat) } : {}) });
        const res = await api<{ places: Place[] }>(`/api/geocode?${params}`, { signal: ctrl.signal });
        setResults(res.places);
        setActive(0);
        setOpen(true);
      } catch (e) {
        if (!ctrl.signal.aborted) setError((e as Error).message);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const pick = (p: Place) => {
    onPick(p);
    setQ("");
    setResults([]);
    setOpen(false);
  };

  return (
    <div className="relative">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder}
        className="pr-9 pl-9"
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !results.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => (a + 1) % results.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a - 1 + results.length) % results.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(results[active]!);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      <span className="absolute top-1/2 right-3 -translate-y-1/2">
        {loading ? (
          <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
        ) : q ? (
          <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-muted-foreground hover:text-foreground">
            <XIcon className="size-4" />
          </button>
        ) : null}
      </span>
      {open && (results.length > 0 || error) && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 max-h-80 overflow-auto rounded-xl border bg-popover p-1 shadow-xl">
          {error && <li className="px-3 py-2 text-sm text-destructive">{error}</li>}
          {results.map((p, i) => (
            <li
              key={p.id + i}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2", i === active && "bg-accent")}
            >
              <MapPinIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.name}</span>
                {p.context && <span className="block truncate text-xs text-muted-foreground">{p.context}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
