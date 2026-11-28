/** Languages the voice guidance can speak. The app's screens stay in English for now. */
export const VOICE_LANGUAGES = ["en", "de", "it", "fr", "es"] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];

export const VOICE_LANGUAGE_LABEL: Record<VoiceLanguage, string> = {
  en: "English",
  de: "Deutsch",
  it: "Italiano",
  fr: "Français",
  es: "Español",
};

/** Preferred regional voice when the device has several (Europe first). */
export const VOICE_LOCALE: Record<VoiceLanguage, string> = {
  en: "en-GB",
  de: "de-DE",
  it: "it-IT",
  fr: "fr-FR",
  es: "es-ES",
};

export function asVoiceLanguage(x: string | null | undefined): VoiceLanguage {
  const code = (x ?? "en").slice(0, 2).toLowerCase();
  return (VOICE_LANGUAGES as readonly string[]).includes(code) ? (code as VoiceLanguage) : "en";
}
