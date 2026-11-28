"use client";

import { useRef, useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api/client";
import { formatDistance } from "@/lib/format";
import type { Preferences } from "@/lib/validation/profile";
import { VOICE_LANGUAGES, VOICE_LANGUAGE_LABEL, type VoiceLanguage } from "@/lib/voice/languages";
import { speaker } from "@/lib/voice/phrases";
import { sayNow } from "@/lib/voice/speech";
import { Volume2Icon } from "lucide-react";
import { Section, SettingRow } from "./section";

/** Preferences save immediately on change (debounced for sliders). */
export function PreferencesForm({ initial }: { initial: Preferences }) {
  const [prefs, setPrefs] = useState(initial);
  const { setTheme } = useTheme();
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  function update<K extends keyof Preferences>(key: K, value: Preferences[K], debounceMs = 0) {
    const previous = prefs[key];
    setPrefs((p) => ({ ...p, [key]: value }));
    if (key === "theme") setTheme(value as string);
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(async () => {
      try {
        await api("/api/me/preferences", { method: "PATCH", body: { [key]: value } });
      } catch (err) {
        setPrefs((p) => ({ ...p, [key]: previous }));
        toast.error(err instanceof ApiError ? err.message : "Couldn't save preference");
      }
    }, debounceMs);
  }

  const rd = prefs.routingDefaults;

  return (
    <div className="grid gap-5">
      <Section title="Display">
        <SettingRow label="Units" htmlFor="units">
          <Select value={prefs.units} onValueChange={(v) => update("units", v as Preferences["units"])}>
            <SelectTrigger id="units" className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="metric">Kilometres</SelectItem>
              <SelectItem value="imperial">Miles</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>
        <Separator />
        <SettingRow label="Theme" description="Sunlight mode maximises contrast outdoors." htmlFor="theme">
          <Select value={prefs.theme} onValueChange={(v) => update("theme", v as Preferences["theme"])}>
            <SelectTrigger id="theme" className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="light">Sunlight</SelectItem>
              <SelectItem value="system">System</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>
      </Section>

      <Section title="Navigation" description="How the app behaves while you ride.">
        <SettingRow label="Voice guidance" htmlFor="voice">
          <Switch id="voice" checked={prefs.voiceEnabled} onCheckedChange={(v) => update("voiceEnabled", v)} />
        </SettingRow>
        <Separator />
        <SettingRow label="Voice language" description="Spoken prompts only; screens stay in English." htmlFor="voicelang">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Test voice"
              disabled={!prefs.voiceEnabled}
              onClick={() => {
                if (!sayNow(samplePrompt(prefs.voiceLanguage, prefs.units), prefs.voiceLanguage)) toast.error("This browser can't speak");
              }}
            >
              <Volume2Icon />
            </Button>
            <Select value={prefs.voiceLanguage} onValueChange={(v) => update("voiceLanguage", v as VoiceLanguage)} disabled={!prefs.voiceEnabled}>
              <SelectTrigger id="voicelang" className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {VOICE_LANGUAGES.map((l) => (
                  <SelectItem key={l} value={l}>{VOICE_LANGUAGE_LABEL[l]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SettingRow>
        <Separator />
        <SettingRow label="Off-route behaviour" description="When you leave the planned road." htmlFor="offroute">
          <Select value={prefs.offRouteStrategy} onValueChange={(v) => update("offRouteStrategy", v as Preferences["offRouteStrategy"])}>
            <SelectTrigger id="offroute" className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="next_waypoint">Reroute to next point</SelectItem>
              <SelectItem value="rejoin_route">Rejoin planned route</SelectItem>
              <SelectItem value="manual">Ask me first</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>
        <Separator />
        <SettingRow label="Automatic rerouting" description="Never routes back to via points you've passed." htmlFor="autoreroute">
          <Switch id="autoreroute" checked={prefs.autoReroute} onCheckedChange={(v) => update("autoReroute", v)} disabled={prefs.offRouteStrategy === "manual"} />
        </SettingRow>
        <Separator />
        <div className="py-3">
          <div className="flex items-baseline justify-between">
            <span className="font-medium" id="notice-label">Announce stops</span>
            <span className="font-display text-lg font-semibold">{formatDistance(prefs.stopApproachNoticeM, prefs.units)} before</span>
          </div>
          <Slider
            aria-labelledby="notice-label"
            className="mt-3"
            min={200}
            max={3000}
            step={100}
            value={[prefs.stopApproachNoticeM]}
            onValueChange={([v]) => update("stopApproachNoticeM", v!, 400)}
          />
        </div>
        <Separator />
        <SettingRow
          label="Auto-complete stops when I ride off"
          description="Otherwise you confirm departure with one tap."
          htmlFor="autodepart"
        >
          <Switch id="autodepart" checked={prefs.autoDepartStops} onCheckedChange={(v) => update("autoDepartStops", v)} />
        </SettingRow>
      </Section>

      <Section title="Route planning defaults" description="Applied to new routes; you can change them per route.">
        <PreferenceSlider
          label="Twisty roads"
          left="Fastest"
          right="Curviest"
          value={rd.curvy}
          onChange={(v) => update("routingDefaults", { ...rd, curvy: v }, 400)}
        />
        <Separator />
        <PreferenceSlider
          label="Motorways"
          left="Use freely"
          right="Avoid"
          value={rd.avoidHighways}
          onChange={(v) => update("routingDefaults", { ...rd, avoidHighways: v }, 400)}
        />
        <Separator />
        <SettingRow label="Avoid tolls" htmlFor="tolls">
          <Switch id="tolls" checked={rd.avoidTolls} onCheckedChange={(v) => update("routingDefaults", { ...rd, avoidTolls: v })} />
        </SettingRow>
        <Separator />
        <SettingRow label="Avoid ferries" htmlFor="ferries">
          <Switch id="ferries" checked={rd.avoidFerries} onCheckedChange={(v) => update("routingDefaults", { ...rd, avoidFerries: v })} />
        </SettingRow>
      </Section>
    </div>
  );
}

function PreferenceSlider({ label, left, right, value, onChange }: { label: string; left: string; right: string; value: number; onChange: (v: number) => void }) {
  const id = label.toLowerCase().replace(/\W+/g, "-");
  return (
    <div className="py-3">
      <span className="font-medium" id={id}>{label}</span>
      <Slider aria-labelledby={id} className="mt-3" min={0} max={1} step={0.05} value={[value]} onValueChange={([v]) => onChange(v!)} />
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}

/** What a rider hears approaching a stop, then the turn after it. */
function samplePrompt(lang: VoiceLanguage, units: Preferences["units"]) {
  const talk = speaker(lang, units);
  return [
    talk.phrase({ kind: "approaching_stop", target: { name: "Glurns", type: "STOP", category: "food", distM: 800 } }),
    talk.maneuver({ type: 15, streetNames: ["SS40"], instruction: "" }, 400),
  ].join(" ");
}
