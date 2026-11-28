"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api/client";

/** Copy a shared route into my routes (sign in first if needed). */
export function CopySharedButton({ token, signedIn, allowCopy }: { token: string; signedIn: boolean; allowCopy: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!allowCopy) return <p className="text-sm text-muted-foreground">The owner shared this route as view-only.</p>;
  if (!signedIn) {
    return (
      <Button asChild size="lg">
        <Link href={`/login?next=${encodeURIComponent(`/s/${token}`)}`}>
          <CopyIcon /> Sign in to save a copy
        </Link>
      </Button>
    );
  }
  return (
    <Button
      size="lg"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { id } = await api<{ id: string }>(`/api/shared/${token}/copy`, { method: "POST" });
          toast.success("Saved to your routes");
          router.push(`/routes/${id}`);
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : "Couldn't copy the route");
          setBusy(false);
        }
      }}
    >
      <CopyIcon /> {busy ? "Saving…" : "Save to my routes"}
    </Button>
  );
}
