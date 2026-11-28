import { VOICE_LOCALE, type VoiceLanguage } from "./languages";

/** Browser speech output. Kept apart from the phrasebook so the latter stays pure and testable. */

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

/** An utterance in the given language, on the best matching installed voice. */
export function utterance(text: string, lang: VoiceLanguage) {
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(lang);
  u.lang = voice?.lang ?? VOICE_LOCALE[lang];
  if (voice) u.voice = voice;
  u.rate = 1.05;
  return u;
}

export function pickVoice(lang: VoiceLanguage): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const norm = (l: string) => l.replace("_", "-").toLowerCase();
  const match = voices.filter((v) => norm(v.lang).startsWith(lang));
  if (!match.length) return null;
  const preferred = VOICE_LOCALE[lang].toLowerCase();
  return (
    match.find((v) => norm(v.lang) === preferred && v.localService) ??
    match.find((v) => norm(v.lang) === preferred) ??
    match.find((v) => v.localService) ??
    match[0]!
  );
}

/** Say one sentence now, interrupting anything queued (settings preview). */
export function sayNow(text: string, lang: VoiceLanguage) {
  if (!canSpeak()) return false;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance(text, lang));
  return true;
}
