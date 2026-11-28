"use client";

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WaypointGlyph } from "@/components/routes/waypoint-badge";
import { DEFAULT_STOP_DURATION_S, STOP_CATEGORY_LABEL } from "@/lib/routing/waypoints";
import { STOP_CATEGORIES, type StopCategory } from "@/lib/routing/types";
import { useBuilder } from "./store";
import { defaultName } from "./timeline";

/** Edit the selected point: name, VIA/STOP, stop category & duration, notes. Changes apply live. */
export function WaypointEditor() {
  const selectedId = useBuilder((s) => s.selectedId);
  const wp = useBuilder((s) => s.waypoints.find((w) => w.id === s.selectedId) ?? null);
  const index = useBuilder((s) => s.waypoints.findIndex((w) => w.id === s.selectedId));
  const { select, updatePoint, setKind, removePoint } = useBuilder.getState();
  const isMiddle = wp?.type === "VIA" || wp?.type === "STOP";

  return (
    <Dialog open={!!selectedId && !!wp} onOpenChange={(o) => !o && select(null)}>
      <DialogContent className="sm:max-w-md">
        {wp && (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-2xl uppercase">
                Point {index + 1}
              </DialogTitle>
              <DialogDescription>
                {wp.type === "VIA"
                  ? "A via point is ridden through: it's ticked off automatically as you pass it."
                  : wp.type === "STOP"
                    ? "A stop is somewhere you halt. Navigation waits for you to confirm arrival and departure."
                    : wp.type === "START"
                      ? "Where the ride begins."
                      : "Where the ride ends."}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="wp-name">Name</Label>
                <Input id="wp-name" value={wp.name} placeholder={defaultName(wp.type)} maxLength={120} onChange={(e) => updatePoint(wp.id, { name: e.target.value })} />
              </div>

              {isMiddle && (
                <div className="grid gap-1.5">
                  <Label>Type</Label>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={wp.type}
                    onValueChange={(v) => v && setKind(wp.id, v as "VIA" | "STOP")}
                    className="w-full"
                  >
                    <ToggleGroupItem value="VIA" className="h-11 flex-1 gap-2" aria-label="Via point">
                      <WaypointGlyph type="VIA" /> Ride through
                    </ToggleGroupItem>
                    <ToggleGroupItem value="STOP" className="h-11 flex-1 gap-2" aria-label="Stop">
                      <WaypointGlyph type="STOP" /> Stop here
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}

              {wp.type === "STOP" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="wp-cat">Category</Label>
                    <Select
                      value={wp.category ?? "other"}
                      onValueChange={(v) => {
                        const c = v as StopCategory;
                        const usingDefault = wp.stopDurationS == null || wp.stopDurationS === DEFAULT_STOP_DURATION_S[wp.category ?? "other"];
                        updatePoint(wp.id, { category: c, ...(usingDefault ? { stopDurationS: DEFAULT_STOP_DURATION_S[c] } : {}) });
                      }}
                    >
                      <SelectTrigger id="wp-cat" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {STOP_CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>{STOP_CATEGORY_LABEL[c]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="wp-dur">Stop length (min)</Label>
                    <Input
                      id="wp-dur"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={1440}
                      value={wp.stopDurationS != null ? Math.round(wp.stopDurationS / 60) : ""}
                      onChange={(e) => {
                        const min = e.target.value === "" ? null : Math.max(0, Math.min(1440, Number(e.target.value)));
                        updatePoint(wp.id, { stopDurationS: min == null ? null : min * 60 });
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-1.5">
                <Label htmlFor="wp-notes">Notes</Label>
                <Textarea id="wp-notes" rows={3} maxLength={2000} value={wp.notes ?? ""} placeholder={wp.type === "STOP" ? "Parking, opening hours, what to order…" : "Optional"} onChange={(e) => updatePoint(wp.id, { notes: e.target.value })} />
              </div>
            </div>

            <DialogFooter className="flex-row justify-between sm:justify-between">
              <Button variant="ghost" className="text-destructive" onClick={() => removePoint(wp.id)}>
                Remove point
              </Button>
              <Button onClick={() => select(null)}>Done</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
