"use client";

import { useEffect, useState } from "react";
import { AlertTriangleIcon, CloudUploadIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { flushOutbox, onOutboxChange, outbox, type OutboxItem } from "@/lib/offline/outbox";

/**
 * Keeps the outbox moving (on load, when back online, when the app regains focus) and shows
 * what's waiting. Conflicts (the server copy changed meanwhile) are resolved by the rider.
 */
export function OutboxPanel({ compact = false }: { compact?: boolean }) {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = () => void outbox.all().then((x) => alive && setItems(x));
    const flush = () => void flushOutbox().then(refresh);
    refresh();
    flush();
    const off = onOutboxChange(refresh);
    const onVisible = () => document.visibilityState === "visible" && flush();
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      off();
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const pending = items.filter((i) => i.status === "pending");
  const problems = items.filter((i) => i.status !== "pending");
  if (!items.length) return null;

  return (
    <div className="grid gap-2" role="status" aria-live="polite">
      {pending.length > 0 && (
        <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
          <CloudUploadIcon className="size-5 shrink-0 text-primary-ink" />
          <span className="flex-1">
            {pending.length === 1 ? "1 change is" : `${pending.length} changes are`} saved on this device and will sync when you&apos;re online.
          </span>
          {!compact && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await flushOutbox();
                setItems(await outbox.all());
                setBusy(false);
              }}
            >
              {busy ? <Loader2Icon className="animate-spin" /> : null} Sync now
            </Button>
          )}
        </div>
      )}
      {problems.map((it) => (
        <div key={it.id} className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangleIcon className="size-4 text-destructive" />
            {it.status === "conflict" ? `“${it.label}” was changed on another device` : `Couldn't sync “${it.label}”`}
          </p>
          <p className="mt-0.5 text-muted-foreground">{it.status === "conflict" ? "Keep your offline changes, or keep the version that's already saved?" : it.error}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {it.status === "conflict" && (
              <Button
                size="sm"
                onClick={async () => {
                  // Overwrite: resend without the version check.
                  const body = JSON.parse(it.body);
                  delete body.version;
                  await outbox.remove(it.id!);
                  await outbox.enqueue({ key: it.key, label: it.label, url: it.url, method: it.method, body: JSON.stringify(body) });
                  await flushOutbox();
                  setItems(await outbox.all());
                }}
              >
                Keep mine
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await outbox.remove(it.id!);
                setItems(await outbox.all());
              }}
            >
              {it.status === "conflict" ? "Keep saved version" : "Discard"}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
