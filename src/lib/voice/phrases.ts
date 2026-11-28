import type { Units } from "@/lib/format";
import type { Maneuver, StopCategory } from "@/lib/routing/types";
import type { Phrase, SpokenTarget } from "@/lib/nav-engine/types";
import type { VoiceLanguage } from "./languages";

/**
 * Spoken guidance in the rider's language and units. Pure: (phrase, language, units) → sentence.
 * Each language is one small lexicon; sentences are built from whole phrases, not word-by-word,
 * so grammar stays natural without a translation framework.
 */

type Dist = { value: number; unit: "m" | "km" | "ft" | "mi" };

/** Rounded the way a person would say it: 50 m steps, 100 ft steps, one decimal under 10. */
export function spokenAmount(meters: number, units: Units): Dist {
  if (units === "imperial") {
    const miles = meters / 1609.344;
    if (miles < 0.2) return { value: Math.max(100, Math.round((meters * 3.28084) / 100) * 100), unit: "ft" };
    return { value: miles < 10 ? Math.round(miles * 10) / 10 : Math.round(miles), unit: "mi" };
  }
  if (meters < 950) return { value: Math.max(50, Math.round(meters / 50) * 50), unit: "m" };
  const km = meters / 1000;
  return { value: km < 10 ? Math.round(km * 10) / 10 : Math.round(km), unit: "km" };
}

type Turn =
  | "continue" | "slight_right" | "right" | "sharp_right" | "uturn" | "sharp_left" | "left" | "slight_left"
  | "exit_right" | "exit_left" | "keep_right" | "keep_left" | "merge" | "roundabout" | "roundabout_exit"
  | "ferry" | "ferry_exit";

/** Valhalla maneuver type → spoken action. null = not announced (start/arrival are the engine's job). */
export function turnFor(type: number): Turn | null {
  switch (type) {
    case 8: case 17: case 22: return "continue";
    case 9: return "slight_right";
    case 10: return "right";
    case 11: return "sharp_right";
    case 12: case 13: return "uturn";
    case 14: return "sharp_left";
    case 15: return "left";
    case 16: return "slight_left";
    case 18: case 20: return "exit_right";
    case 19: case 21: return "exit_left";
    case 23: return "keep_right";
    case 24: return "keep_left";
    case 25: case 37: case 38: return "merge";
    case 26: return "roundabout";
    case 27: return "roundabout_exit";
    case 28: return "ferry";
    case 29: return "ferry_exit";
    default: return null; // 0 none, 1–3 start, 4–6 arrival, 7 name change
  }
}

type Lexicon = {
  amount(d: Dist, fmt: (n: number) => string): string;
  stopFallback: string;
  pointFallback: string;
  category: Record<StopCategory, string>;
  target(name: string, amount: string): string;
  start(next: string | null): string;
  next(t: string): string;
  viaPassed(names: string | null): string;
  approaching(t: SpokenTarget, amount: string, cat: string | null): string;
  arrived(name: string): string;
  passedStop(name: string): string;
  stopDone(skipped: boolean, name: string): string;
  offRoute(target: { name: string } | null): string;
  backOnRoute: string;
  rerouted(name: string): string;
  completed(dest: { name: string } | null): string;
  turn: Record<Turn, string>;
  onto(action: string, street: string): string;
  /** "In 300 meters, turn right" */
  ahead(amount: string, action: string): string;
};

const lower = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);
const list = (names: string[], and: string) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}`);

const EN: Lexicon = {
  amount: ({ value, unit }, f) =>
    `${f(value)} ${{ m: "meters", km: value === 1 ? "kilometer" : "kilometers", ft: "feet", mi: value === 1 ? "mile" : "miles" }[unit]}`,
  stopFallback: "your stop",
  pointFallback: "the next point",
  category: { fuel: "Fuel", food: "Food", lodging: "Lodging", viewpoint: "Viewpoint", rest: "Rest", attraction: "Attraction", repair: "Repair", other: "" },
  target: (name, a) => `${name}, in ${a}`,
  start: (t) => (t ? `Let's ride. First, ${t}.` : "Let's ride."),
  next: (t) => ` Next, ${t}.`,
  viaPassed: (n) => `Passed ${n ?? "via point"}.`,
  approaching: (t, a, cat) =>
    t.type === "DESTINATION"
      ? `Destination, ${t.name || "end of route"}, in ${a}.`
      : `${cat ? `${cat} stop` : "Stop"}${t.name ? `, ${t.name},` : ""} in ${a}.`,
  arrived: (n) => `You have arrived at ${n || "your stop"}.`,
  passedStop: (n) => `You passed ${n || "your stop"}. Turn back or skip it.`,
  stopDone: (skipped, n) => `${skipped ? "Skipped" : "Leaving"} ${n || "this point"}.`,
  offRoute: (t) => `Off route.${t ? ` Heading to ${t.name || "your next point"}.` : ""}`,
  backOnRoute: "Back on route.",
  rerouted: (n) => `New route to ${n || "your next point"}.`,
  completed: (d) => (d ? `You have arrived at ${d.name || "your destination"}. Ride complete.` : "Ride complete."),
  turn: {
    continue: "Continue straight", slight_right: "Bear right", right: "Turn right", sharp_right: "Turn sharp right",
    uturn: "Make a U-turn", sharp_left: "Turn sharp left", left: "Turn left", slight_left: "Bear left",
    exit_right: "Take the exit on the right", exit_left: "Take the exit on the left", keep_right: "Keep right",
    keep_left: "Keep left", merge: "Merge", roundabout: "Enter the roundabout", roundabout_exit: "Exit the roundabout",
    ferry: "Board the ferry", ferry_exit: "Leave the ferry",
  },
  onto: (a, s) => `${a} onto ${s}`,
  ahead: (a, act) => `In ${a}, ${lower(act)}`,
};

const DE: Lexicon = {
  amount: ({ value, unit }, f) =>
    `${f(value)} ${{ m: "Metern", km: value === 1 ? "Kilometer" : "Kilometern", ft: "Fuß", mi: value === 1 ? "Meile" : "Meilen" }[unit]}`,
  stopFallback: "dein Halt",
  pointFallback: "der nächste Punkt",
  category: { fuel: "Tanken", food: "Essen", lodging: "Unterkunft", viewpoint: "Aussicht", rest: "Pause", attraction: "Sehenswürdigkeit", repair: "Werkstatt", other: "" },
  target: (name, a) => `${name}, in ${a}`,
  start: (t) => (t ? `Los geht's. Zuerst: ${t}.` : "Los geht's."),
  next: (t) => ` Als Nächstes: ${t}.`,
  viaPassed: (n) => `${n ?? "Wegpunkt"} passiert.`,
  approaching: (t, a, cat) =>
    t.type === "DESTINATION"
      ? `Ziel, ${t.name || "Ende der Route"}, in ${a}.`
      : `Halt${cat ? ` (${cat})` : ""}${t.name ? `, ${t.name},` : ""} in ${a}.`,
  arrived: (n) => (n ? `Du hast ${n} erreicht.` : "Du hast deinen Halt erreicht."),
  passedStop: (n) => `Du bist an ${n || "deinem Halt"} vorbeigefahren. Wende oder überspringe ihn.`,
  stopDone: (skipped, n) => (skipped ? `${n || "Punkt"} übersprungen.` : `Weiterfahrt von ${n || "hier"}.`),
  offRoute: (t) => `Abseits der Route.${t ? (t.name ? ` Weiter Richtung ${t.name}.` : " Weiter zum nächsten Punkt.") : ""}`,
  backOnRoute: "Wieder auf der Route.",
  rerouted: (n) => (n ? `Neue Route nach ${n}.` : "Neue Route zum nächsten Punkt."),
  completed: (d) => (d ? `${d.name ? `Du hast ${d.name} erreicht.` : "Du hast dein Ziel erreicht."} Fahrt beendet.` : "Fahrt beendet."),
  turn: {
    continue: "Geradeaus weiterfahren", slight_right: "Leicht rechts halten", right: "Rechts abbiegen", sharp_right: "Scharf rechts abbiegen",
    uturn: "Wenden", sharp_left: "Scharf links abbiegen", left: "Links abbiegen", slight_left: "Leicht links halten",
    exit_right: "Die Ausfahrt rechts nehmen", exit_left: "Die Ausfahrt links nehmen", keep_right: "Rechts halten",
    keep_left: "Links halten", merge: "Einfädeln", roundabout: "In den Kreisverkehr einfahren", roundabout_exit: "Den Kreisverkehr verlassen",
    ferry: "Auf die Fähre fahren", ferry_exit: "Die Fähre verlassen",
  },
  onto: (a, s) => `${a} auf ${s}`,
  ahead: (a, act) => `In ${a} ${lower(act)}`,
};

const IT: Lexicon = {
  amount: ({ value, unit }, f) =>
    `${f(value)} ${{ m: "metri", km: value === 1 ? "chilometro" : "chilometri", ft: "piedi", mi: value === 1 ? "miglio" : "miglia" }[unit]}`,
  stopFallback: "la sosta",
  pointFallback: "il prossimo punto",
  category: { fuel: "rifornimento", food: "pranzo", lodging: "alloggio", viewpoint: "panorama", rest: "pausa", attraction: "attrazione", repair: "officina", other: "" },
  target: (name, a) => `${name}, tra ${a}`,
  start: (t) => (t ? `Partiamo. Prima tappa: ${t}.` : "Partiamo."),
  next: (t) => ` Prossimo: ${t}.`,
  viaPassed: (n) => `Superato ${n ?? "il punto di passaggio"}.`,
  approaching: (t, a, cat) =>
    t.type === "DESTINATION"
      ? `Destinazione, ${t.name || "fine del percorso"}, tra ${a}.`
      : `Sosta${cat ? ` (${cat})` : ""}${t.name ? `, ${t.name},` : ""} tra ${a}.`,
  arrived: (n) => (n ? `Sei arrivato a ${n}.` : "Sei arrivato alla sosta."),
  passedStop: (n) => `Hai superato ${n || "la sosta"}. Torna indietro o saltala.`,
  stopDone: (skipped, n) => (skipped ? `${n || "Punto"} saltato.` : `Si riparte da ${n || "qui"}.`),
  offRoute: (t) => `Fuori percorso.${t ? (t.name ? ` Direzione ${t.name}.` : " Verso il prossimo punto.") : ""}`,
  backOnRoute: "Di nuovo sul percorso.",
  rerouted: (n) => `Nuovo percorso verso ${n || "il prossimo punto"}.`,
  completed: (d) => (d ? `${d.name ? `Sei arrivato a ${d.name}.` : "Sei arrivato a destinazione."} Giro completato.` : "Giro completato."),
  turn: {
    continue: "Prosegui dritto", slight_right: "Tieni leggermente la destra", right: "Svolta a destra", sharp_right: "Svolta decisamente a destra",
    uturn: "Fai inversione", sharp_left: "Svolta decisamente a sinistra", left: "Svolta a sinistra", slight_left: "Tieni leggermente la sinistra",
    exit_right: "Prendi l'uscita a destra", exit_left: "Prendi l'uscita a sinistra", keep_right: "Tieni la destra",
    keep_left: "Tieni la sinistra", merge: "Immettiti", roundabout: "Entra nella rotonda", roundabout_exit: "Esci dalla rotonda",
    ferry: "Imbarcati sul traghetto", ferry_exit: "Sbarca dal traghetto",
  },
  onto: (a, s) => `${a} su ${s}`,
  ahead: (a, act) => `Tra ${a}, ${lower(act)}`,
};

const FR: Lexicon = {
  amount: ({ value, unit }, f) =>
    `${f(value)} ${{ m: "mètres", km: value < 2 ? "kilomètre" : "kilomètres", ft: "pieds", mi: value < 2 ? "mile" : "miles" }[unit]}`,
  stopFallback: "votre arrêt",
  pointFallback: "le prochain point",
  category: { fuel: "carburant", food: "repas", lodging: "hébergement", viewpoint: "panorama", rest: "pause", attraction: "visite", repair: "garage", other: "" },
  target: (name, a) => `${name}, dans ${a}`,
  start: (t) => (t ? `C'est parti. Premier point : ${t}.` : "C'est parti."),
  next: (t) => ` Ensuite : ${t}.`,
  viaPassed: (n) => `${n ?? "Point de passage"} passé.`,
  approaching: (t, a, cat) =>
    t.type === "DESTINATION"
      ? `Destination, ${t.name || "fin de l'itinéraire"}, dans ${a}.`
      : `Arrêt${cat ? ` ${cat}` : ""}${t.name ? `, ${t.name},` : ""} dans ${a}.`,
  arrived: (n) => (n ? `Vous êtes arrivé à ${n}.` : "Vous êtes arrivé à votre arrêt."),
  passedStop: (n) => `Vous avez dépassé ${n || "votre arrêt"}. Faites demi-tour ou passez-le.`,
  stopDone: (skipped, n) => (skipped ? `${n || "Point"} ignoré.` : `Départ de ${n || "ce point"}.`),
  offRoute: (t) => `Hors itinéraire.${t ? (t.name ? ` Direction ${t.name}.` : " Vers le prochain point.") : ""}`,
  backOnRoute: "De retour sur l'itinéraire.",
  rerouted: (n) => `Nouvel itinéraire vers ${n || "le prochain point"}.`,
  completed: (d) => (d ? `${d.name ? `Vous êtes arrivé à ${d.name}.` : "Vous êtes arrivé à destination."} Trajet terminé.` : "Trajet terminé."),
  turn: {
    continue: "Continuez tout droit", slight_right: "Serrez à droite", right: "Tournez à droite", sharp_right: "Tournez franchement à droite",
    uturn: "Faites demi-tour", sharp_left: "Tournez franchement à gauche", left: "Tournez à gauche", slight_left: "Serrez à gauche",
    exit_right: "Prenez la sortie à droite", exit_left: "Prenez la sortie à gauche", keep_right: "Restez à droite",
    keep_left: "Restez à gauche", merge: "Insérez-vous", roundabout: "Prenez le rond-point", roundabout_exit: "Sortez du rond-point",
    ferry: "Embarquez sur le ferry", ferry_exit: "Quittez le ferry",
  },
  onto: (a, s) => `${a} sur ${s}`,
  ahead: (a, act) => `Dans ${a}, ${lower(act)}`,
};

const ES: Lexicon = {
  amount: ({ value, unit }, f) =>
    `${f(value)} ${{ m: "metros", km: value === 1 ? "kilómetro" : "kilómetros", ft: "pies", mi: value === 1 ? "milla" : "millas" }[unit]}`,
  stopFallback: "tu parada",
  pointFallback: "el siguiente punto",
  category: { fuel: "gasolina", food: "comida", lodging: "alojamiento", viewpoint: "mirador", rest: "descanso", attraction: "visita", repair: "taller", other: "" },
  target: (name, a) => `${name}, en ${a}`,
  start: (t) => (t ? `¡Vamos! Primero: ${t}.` : "¡Vamos!"),
  next: (t) => ` Siguiente: ${t}.`,
  viaPassed: (n) => `Pasado ${n ?? "el punto de paso"}.`,
  approaching: (t, a, cat) =>
    t.type === "DESTINATION"
      ? `Destino, ${t.name || "fin de la ruta"}, en ${a}.`
      : `Parada${cat ? ` (${cat})` : ""}${t.name ? `, ${t.name},` : ""} en ${a}.`,
  arrived: (n) => (n ? `Has llegado a ${n}.` : "Has llegado a tu parada."),
  passedStop: (n) => `Has pasado ${n || "tu parada"}. Da la vuelta u omítela.`,
  stopDone: (skipped, n) => (skipped ? `${n || "Punto"} omitido.` : `Saliendo de ${n || "este punto"}.`),
  offRoute: (t) => `Fuera de ruta.${t ? (t.name ? ` Dirección ${t.name}.` : " Hacia el siguiente punto.") : ""}`,
  backOnRoute: "De vuelta en la ruta.",
  rerouted: (n) => `Nueva ruta hacia ${n || "el siguiente punto"}.`,
  completed: (d) => (d ? `${d.name ? `Has llegado a ${d.name}.` : "Has llegado a tu destino."} Ruta completada.` : "Ruta completada."),
  turn: {
    continue: "Sigue recto", slight_right: "Gira ligeramente a la derecha", right: "Gira a la derecha", sharp_right: "Gira bruscamente a la derecha",
    uturn: "Da la vuelta", sharp_left: "Gira bruscamente a la izquierda", left: "Gira a la izquierda", slight_left: "Gira ligeramente a la izquierda",
    exit_right: "Toma la salida de la derecha", exit_left: "Toma la salida de la izquierda", keep_right: "Mantente a la derecha",
    keep_left: "Mantente a la izquierda", merge: "Incorpórate", roundabout: "Entra en la rotonda", roundabout_exit: "Sal de la rotonda",
    ferry: "Sube al ferry", ferry_exit: "Baja del ferry",
  },
  onto: (a, s) => `${a} hacia ${s}`,
  ahead: (a, act) => `En ${a}, ${lower(act)}`,
};

const LEXICON: Record<VoiceLanguage, Lexicon> = { en: EN, de: DE, it: IT, fr: FR, es: ES };
const AND: Record<VoiceLanguage, string> = { en: "and", de: "und", it: "e", fr: "et", es: "y" };
const THEN: Record<VoiceLanguage, string> = { en: "then", de: "dann", it: "poi", fr: "puis", es: "luego" };

type SpokenManeuver = Pick<Maneuver, "type" | "streetNames" | "verbalPre" | "instruction">;

/**
 * When to speak a turn, scaled by speed: an early prompt ~30 s ahead (500 m–2 km) and a final one
 * ~7 s ahead (100–400 m). At 50 km/h that is 500 m / 100 m; at 110 km/h about 920 m / 215 m.
 */
export function promptDistances(speedMs: number | null | undefined) {
  const v = speedMs && speedMs > 0 ? speedMs : 14; // ~50 km/h when unknown
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
  return { early: clamp(v * 30, 500, 2000), near: clamp(v * 7, 100, 400) };
}

/** Two turns this close together are spoken as one ("turn right, then turn left"). */
export const CHAIN_WITHIN_M = 150;

export type Speaker = {
  phrase(p: Phrase): string;
  /**
   * Turn prompt; `distM` set = early prompt ("In 800 meters, turn right"); `then` = a turn right
   * after this one, chained onto it. null = not spoken.
   */
  maneuver(m: SpokenManeuver, distM?: number, then?: SpokenManeuver): string | null;
  distance(m: number): string;
};

export function speaker(lang: VoiceLanguage, units: Units): Speaker {
  const L = LEXICON[lang];
  const num = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const amount = (m: number) => L.amount(spokenAmount(m, units), (n) => num.format(n));
  const target = (t: SpokenTarget | null) =>
    t ? L.target(t.name || (t.type === "STOP" ? L.stopFallback : L.pointFallback), amount(t.distM)) : null;
  const cat = (c: StopCategory | null) => (c ? L.category[c] || null : null);
  const actionFor = (m: SpokenManeuver) => {
    const turn = turnFor(m.type);
    if (!turn) return null;
    // Valhalla's own English prompt is richer (exit numbers, signs); use it when speaking English.
    const street = m.streetNames?.[0];
    return lang === "en" && m.verbalPre ? m.verbalPre.replace(/\.$/, "") : street ? L.onto(L.turn[turn], street) : L.turn[turn];
  };

  return {
    distance: amount,
    phrase(p) {
      switch (p.kind) {
        case "start": return L.start(target(p.next));
        case "via_passed": {
          const t = target(p.next);
          return L.viaPassed(p.names.length ? list(p.names, AND[lang]) : null) + (t ? L.next(t) : "");
        }
        case "approaching_stop": return L.approaching(p.target, amount(p.target.distM), cat(p.target.category));
        case "arrived_stop": return L.arrived(p.name);
        case "passed_stop": return L.passedStop(p.name);
        case "stop_completed": {
          const t = target(p.next);
          return L.stopDone(p.skipped, p.name) + (t ? L.next(t) : "");
        }
        case "off_route": return L.offRoute(p.target);
        case "back_on_route": return L.backOnRoute;
        case "rerouted": return L.rerouted(p.name);
        case "completed": return L.completed(p.destination);
      }
    },
    maneuver(m, distM, then) {
      const action = actionFor(m);
      if (!action) return null;
      const next = then ? actionFor(then) : null;
      const first = distM == null ? action : L.ahead(amount(distM), action);
      return next ? `${first}, ${THEN[lang]} ${lower(next)}.` : `${first}.`;
    },
  };
}
