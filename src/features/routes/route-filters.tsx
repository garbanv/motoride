"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { SearchIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Search + Active/Archived + collection chips, all reflected in the URL (?q=&archived=&collection=). */
export function RouteFilters({ collections }: { collections: { id: string; name: string; routeCount: number }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [pending, start] = useTransition();
  const archived = params.get("archived") === "true";
  const collection = params.get("collection");

  const push = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    start(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };

  useEffect(() => {
    if ((params.get("q") ?? "") === q) return;
    const t = setTimeout(() => push({ q: q.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const chip = (active: boolean) =>
    cn(
      "h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium transition-colors",
      active ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <div className={cn("grid gap-3", pending && "opacity-80")}>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Search your routes" placeholder="Search routes, places, stops…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <button type="button" className={chip(!archived && !collection)} onClick={() => push({ archived: null, collection: null })}>
          Active
        </button>
        <button type="button" className={chip(archived)} onClick={() => push({ archived: "true", collection: null })}>
          Archived
        </button>
        {collections.map((c) => (
          <button key={c.id} type="button" className={chip(collection === c.id)} onClick={() => push({ collection: c.id, archived: null })}>
            {c.name} <span className="opacity-70">{c.routeCount}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
