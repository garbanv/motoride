"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2Icon, CloudDownloadIcon, Loader2Icon, RefreshCwIcon, Trash2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { downloadRoute, formatBytes, offlineRoutes, removeDownload, type DownloadProgress, type OfflineRoute } from "./downloads";

/** Save / update / remove a route's offline copy (route data + map corridor). */
export function OfflineButton({ routeId, version }: { routeId: string; version: number }) {
  const [saved, setSaved] = useState<OfflineRoute | null | undefined>(undefined);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    void offlineRoutes.get(routeId).then((r) => setSaved(r ?? null));
    return () => abort.current?.abort();
  }, [routeId]);

  const start = async () => {
    abort.current = new AbortController();
    setProgress({ done: 0, total: 1, bytes: 0 });
    try {
      const rec = await downloadRoute(routeId, setProgress, abort.current.signal);
      setSaved(rec);
      toast.success(`Saved for offline · ${formatBytes(rec.bytes)}`);
    } catch (err) {
      if (!abort.current.signal.aborted) toast.error(err instanceof Error ? err.message : "Download failed");
    } finally {
      setProgress(null);
    }
  };

  if (saved === undefined) return null;

  if (progress) {
    const pct = Math.round((progress.done / Math.max(1, progress.total)) * 100);
    return (
      <Button size="lg" variant="outline" onClick={() => abort.current?.abort()} aria-label={`Downloading ${pct}%. Cancel`}>
        <Loader2Icon className="animate-spin" /> {pct}% · {formatBytes(progress.bytes)} <XIcon />
      </Button>
    );
  }

  if (!saved) {
    return (
      <Button size="lg" variant="outline" onClick={start}>
        <CloudDownloadIcon /> Save offline
      </Button>
    );
  }

  const outdated = saved.version !== version;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" variant="outline" className={outdated ? "border-primary" : undefined}>
          {outdated ? <RefreshCwIcon /> : <CheckCircle2Icon className="text-success" />}
          {outdated ? "Update offline copy" : `Offline · ${formatBytes(saved.bytes)}`}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {outdated && (
          <DropdownMenuItem onSelect={start}>
            <RefreshCwIcon /> Download the latest version
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href={`/ride?route=${routeId}`}>Ride offline copy</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/saved">All saved routes</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onSelect={async () => {
            await removeDownload(routeId);
            setSaved(null);
            toast.success("Offline copy removed");
          }}
        >
          <Trash2Icon /> Remove offline copy
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
