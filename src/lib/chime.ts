import type { MascotMood } from "@/components/MascotOwl";

let audio: AudioContext | null = null;

function context() {
  if (typeof window === "undefined") return null;
  const Context =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  if (!audio) audio = new Context();
  return audio;
}

export function unlockChime() {
  const current = context();
  if (current?.state === "suspended") void current.resume();
}

export function playChime(mood: MascotMood) {
  const current = context();
  if (!current) return;
  if (current.state === "suspended") void current.resume();
  const notes =
    mood === "happy" ? [523.25, 659.25] : mood === "attentive" ? [392] : [349.23, 415.3];
  const peak = mood === "gentle" ? 0.03 : 0.045;
  const now = current.currentTime;
  for (const [index, frequency] of notes.entries()) {
    const oscillator = current.createOscillator();
    const gain = current.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    const start = now + index * 0.09;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
    oscillator.connect(gain);
    gain.connect(current.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.32);
  }
}
