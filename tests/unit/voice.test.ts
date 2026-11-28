import { describe, expect, it } from "vitest";
import { VOICE_LANGUAGES, asVoiceLanguage } from "@/lib/voice/languages";
import { promptDistances, speaker, spokenAmount, turnFor } from "@/lib/voice/phrases";
import type { Phrase } from "@/lib/nav-engine";

const stop = { name: "Glurns", type: "STOP" as const, category: "food" as const, distM: 1520 };

describe("spoken distances", () => {
  it("rounds like a person would, in both unit systems", () => {
    expect(spokenAmount(312, "metric")).toEqual({ value: 300, unit: "m" });
    expect(spokenAmount(20, "metric")).toEqual({ value: 50, unit: "m" });
    expect(spokenAmount(1520, "metric")).toEqual({ value: 1.5, unit: "km" });
    expect(spokenAmount(23_400, "metric")).toEqual({ value: 23, unit: "km" });
    expect(spokenAmount(150, "imperial")).toEqual({ value: 500, unit: "ft" });
    expect(spokenAmount(1609.344, "imperial")).toEqual({ value: 1, unit: "mi" });
  });

  it("uses the language's decimal separator and singular forms", () => {
    expect(speaker("en", "metric").distance(1000)).toBe("1 kilometer");
    expect(speaker("en", "imperial").distance(800)).toBe("0.5 miles");
    expect(speaker("de", "metric").distance(1520)).toBe("1,5 Kilometern");
    expect(speaker("it", "metric").distance(400)).toBe("400 metri");
    expect(speaker("fr", "metric").distance(1500)).toBe("1,5 kilomètre");
    expect(speaker("es", "imperial").distance(3219)).toBe("2 millas");
  });
});

describe("phrases", () => {
  it("speaks the engine's announcements in English as before", () => {
    const en = speaker("en", "metric");
    expect(en.phrase({ kind: "approaching_stop", target: stop })).toBe("Food stop, Glurns, in 1.5 kilometers.");
    expect(en.phrase({ kind: "via_passed", names: ["Stelvio", "Umbrail"], next: stop })).toBe(
      "Passed Stelvio and Umbrail. Next, Glurns, in 1.5 kilometers.",
    );
    expect(en.phrase({ kind: "via_passed", names: [], next: null })).toBe("Passed via point.");
    expect(en.phrase({ kind: "completed", destination: { name: "Nauders" } })).toBe("You have arrived at Nauders. Ride complete.");
    expect(en.phrase({ kind: "off_route", target: { name: "" } })).toBe("Off route. Heading to your next point.");
  });

  it("follows the chosen units", () => {
    expect(speaker("en", "imperial").phrase({ kind: "start", next: { ...stop, distM: 8047 } })).toBe("Let's ride. First, Glurns, in 5 miles.");
  });

  it("renders every phrase in every language without gaps", () => {
    const phrases: Phrase[] = [
      { kind: "start", next: stop },
      { kind: "start", next: null },
      { kind: "via_passed", names: ["Stelvio"], next: stop },
      { kind: "approaching_stop", target: { ...stop, name: "", category: null } },
      { kind: "approaching_stop", target: { ...stop, type: "DESTINATION" } },
      { kind: "arrived_stop", name: "" },
      { kind: "passed_stop", name: "Glurns" },
      { kind: "stop_completed", skipped: true, name: "Glurns", next: null },
      { kind: "stop_completed", skipped: false, name: "", next: stop },
      { kind: "off_route", target: null },
      { kind: "back_on_route" },
      { kind: "rerouted", name: "" },
      { kind: "completed", destination: null },
    ];
    for (const lang of VOICE_LANGUAGES) {
      const s = speaker(lang, "metric");
      for (const p of phrases) {
        const text = s.phrase(p);
        expect(text, `${lang} ${p.kind}`).toMatch(/\S/);
        expect(text, `${lang} ${p.kind}`).not.toMatch(/undefined|null|NaN|,\s*,|\s{2}/);
      }
    }
    expect(speaker("de", "metric").phrase({ kind: "approaching_stop", target: stop })).toBe("Halt (Essen), Glurns, in 1,5 Kilometern.");
    expect(speaker("it", "metric").phrase({ kind: "arrived_stop", name: "Glorenza" })).toBe("Sei arrivato a Glorenza.");
  });
});

describe("turn prompts", () => {
  it("never announces arrivals or departures as turns (the engine owns waypoints)", () => {
    for (const t of [0, 1, 2, 3, 4, 5, 6, 7]) expect(turnFor(t)).toBeNull();
    expect(speaker("en", "metric").maneuver({ type: 4, instruction: "You have arrived at your destination.", verbalPre: "You have arrived." })).toBeNull();
  });

  it("uses Valhalla's English prompt in English and composes other languages", () => {
    const m = { type: 10, streetNames: ["SS38"], instruction: "Turn right onto SS38.", verbalPre: "Turn right onto S S 38." };
    expect(speaker("en", "metric").maneuver(m)).toBe("Turn right onto S S 38.");
    expect(speaker("en", "metric").maneuver(m, 812)).toBe("In 800 meters, turn right onto S S 38.");
    expect(speaker("de", "metric").maneuver(m, 812)).toBe("In 800 Metern rechts abbiegen auf SS38.");
    expect(speaker("fr", "metric").maneuver({ ...m, streetNames: [] })).toBe("Tournez à droite.");
    expect(speaker("es", "imperial").maneuver({ type: 26, instruction: "" }, 400)).toBe("En 0,2 millas, entra en la rotonda.");
  });
});

it("falls back to English for unknown stored languages", () => {
  expect(asVoiceLanguage("de-AT")).toBe("de");
  expect(asVoiceLanguage("pt")).toBe("en");
  expect(asVoiceLanguage(undefined)).toBe("en");
});

describe("prompt timing", () => {
  it("speaks earlier at speed and chains close turns", () => {
    expect(promptDistances(50 / 3.6)).toEqual({ early: 500, near: 100 });
    const fast = promptDistances(110 / 3.6);
    expect(Math.round(fast.early)).toBe(917);
    expect(Math.round(fast.near)).toBe(214);
    expect(promptDistances(null)).toEqual({ early: 500, near: 100 });
    const right = { type: 10, instruction: "", streetNames: ["SS38"] };
    expect(speaker("en", "metric").maneuver(right, undefined, { type: 15, instruction: "" })).toBe("Turn right onto SS38, then turn left.");
    expect(speaker("it", "metric").maneuver(right, undefined, { type: 15, instruction: "" })).toBe("Svolta a destra su SS38, poi svolta a sinistra.");
  });
});
