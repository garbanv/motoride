"use client";

import { useRef } from "react";
import { UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { GpxError, parseGpx, type GpxImport } from "@/lib/gpx/parse";

export function GpxImportButton({ onImport, variant = "outline" }: { onImport: (r: GpxImport) => void; variant?: "outline" | "ghost" | "secondary" }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".gpx,application/gpx+xml,application/xml,text/xml"
        className="sr-only"
        aria-label="GPX file"
        data-testid="gpx-input"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const result = parseGpx(await file.text());
            onImport(result);
            result.notes.forEach((n) => toast.info(n));
          } catch (err) {
            toast.error(err instanceof GpxError ? err.message : "Couldn't read that GPX file");
          }
        }}
      />
      <Button type="button" variant={variant} onClick={() => input.current?.click()}>
        <UploadIcon /> Import GPX
      </Button>
    </>
  );
}
