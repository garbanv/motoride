"use client";

import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Visibility } from "@/lib/validation/profile";
import { useBuilder } from "./store";

export function RouteSettings() {
  const description = useBuilder((s) => s.description);
  const visibility = useBuilder((s) => s.visibility);
  const o = useBuilder((s) => s.options);
  const { setMeta, setOptions } = useBuilder.getState();

  return (
    <div className="grid gap-5">
      <div className="grid gap-1.5">
        <Label htmlFor="rt-desc">Description</Label>
        <Textarea id="rt-desc" rows={3} maxLength={5000} value={description} onChange={(e) => setMeta({ description: e.target.value })} placeholder="What makes this ride worth it?" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rt-vis">Visibility</Label>
        <Select value={visibility} onValueChange={(v) => setMeta({ visibility: v as Visibility })}>
          <SelectTrigger id="rt-vis" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="private">Private — only you</SelectItem>
            <SelectItem value="unlisted">Unlisted — anyone with the link</SelectItem>
            <SelectItem value="public">Public — listed in Explore</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <OptionSlider label="Twisty roads" left="Fastest" right="Curviest" value={o.curvy} onChange={(v) => setOptions({ curvy: v })} />
      <OptionSlider label="Motorways" left="Use freely" right="Avoid" value={o.avoidHighways} onChange={(v) => setOptions({ avoidHighways: v })} />
      <div className="flex items-center justify-between">
        <Label htmlFor="rt-tolls">Avoid tolls</Label>
        <Switch id="rt-tolls" checked={o.avoidTolls} onCheckedChange={(v) => setOptions({ avoidTolls: v })} />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="rt-ferry">Avoid ferries</Label>
        <Switch id="rt-ferry" checked={o.avoidFerries} onCheckedChange={(v) => setOptions({ avoidFerries: v })} />
      </div>
    </div>
  );
}

function OptionSlider({ label, left, right, value, onChange }: { label: string; left: string; right: string; value: number; onChange: (v: number) => void }) {
  const id = `opt-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div>
      <span id={id} className="text-sm font-medium">{label}</span>
      {/* Commit on release only: each change recalculates the route. */}
      <Slider aria-labelledby={id} className="mt-3" min={0} max={1} step={0.1} defaultValue={[value]} onValueCommit={([v]) => onChange(v!)} />
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}
