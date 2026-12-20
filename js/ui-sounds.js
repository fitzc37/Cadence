/**
 * Centralized Web Audio API sound manager for Cadence.
 * Synthesizes short, restrained cues with zero external audio files.
 * Safe under browser autoplay policies and when audio is unavailable.
 */

const SOUND_KEY = "cadence_ui_sounds_v1";
const VOLUME_KEY = "cadence_ui_sound_volume_v1";
const DEFAULT_VOLUME = 0.35; // Restrained default (0.0 – 1.0)

let audioContext = null;

function clampVolume(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, num));
}

export function soundsEnabled() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundsEnabled(enabled) {
  const next = Boolean(enabled);
  try {
    localStorage.setItem(SOUND_KEY, next ? "on" : "off");
  } catch {
    // Ignore storage errors; audio preference remains non-critical.
  }
  return next;
}

export function toggleSounds() {
  return setSoundsEnabled(!soundsEnabled());
}

export function getSoundVolume() {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    return raw === null ? DEFAULT_VOLUME : clampVolume(raw);
  } catch {
    return DEFAULT_VOLUME;
  }
}

export function setSoundVolume(value) {
  const vol = clampVolume(value);
  try {
    localStorage.setItem(VOLUME_KEY, String(vol));
  } catch {
    // Ignore storage errors.
  }
  return vol;
}

function getContext() {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext) {
    audioContext = new AudioContextClass();
  }
  if (audioContext.state === "suspended") {
    audioContext.resume().catch(() => {});
  }
  return audioContext;
}



/**
 * Sound presets:
 * Each note = { f: Hz, d: duration(s), t: offset(s), type: oscillator, gain: multiplier }
 */
const PRESETS = {
  complete: [
    { f: 587.33, d: 0.14, t: 0.0, type: "sine", gain: 0.16 },
    { f: 783.99, d: 0.19, t: 0.075, type: "sine", gain: 0.18 }
  ],
  uncomplete: [
    { f: 523.25, d: 0.11, t: 0.0, type: "sine", gain: 0.09 },
    { f: 415.30, d: 0.13, t: 0.055, type: "sine", gain: 0.07 }
  ],
  objective: [
    { f: 440.00, d: 0.18, t: 0.0, type: "triangle", gain: 0.13 },
    { f: 554.37, d: 0.22, t: 0.08, type: "sine", gain: 0.14 },
    { f: 659.25, d: 0.28, t: 0.16, type: "sine", gain: 0.11 }
  ],
  segment: [
    { f: 523.25, d: 0.16, t: 0.0, type: "sine", gain: 0.15 },
    { f: 659.25, d: 0.18, t: 0.085, type: "sine", gain: 0.16 },
    { f: 783.99, d: 0.28, t: 0.17, type: "sine", gain: 0.18 }
  ],
  claim: [
    { f: 523.25, d: 0.16, t: 0.0, type: "triangle", gain: 0.14 },
    { f: 659.25, d: 0.18, t: 0.07, type: "sine", gain: 0.16 },
    { f: 783.99, d: 0.2, t: 0.14, type: "sine", gain: 0.17 },
    { f: 1046.50, d: 0.36, t: 0.22, type: "sine", gain: 0.13 }
  ],
  focusStart: [
    { f: 392.00, d: 0.16, t: 0.0, type: "sine", gain: 0.11 },
    { f: 523.25, d: 0.22, t: 0.07, type: "sine", gain: 0.09 }
  ],
  focus: [
    { f: 523.25, d: 0.32, t: 0.0, type: "sine", gain: 0.17 },
    { f: 659.25, d: 0.36, t: 0.12, type: "sine", gain: 0.17 },
    { f: 783.99, d: 0.52, t: 0.24, type: "triangle", gain: 0.12 }
  ],
  error: [
    { f: 220.00, d: 0.16, t: 0.0, type: "triangle", gain: 0.11 },
    { f: 196.00, d: 0.2, t: 0.09, type: "triangle", gain: 0.09 }
  ]
};

export function playSound(kind = "complete") {
  if (!soundsEnabled()) return;
  const volume = getSoundVolume();
  if (volume <= 0.001) return;

  const notes = PRESETS[kind] || PRESETS.complete;
  try {
    const ctx = getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    notes.forEach((note) => {
      const start = now + note.t;
      const peak = Math.max(0.0005, note.gain * volume);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type || "sine";
      osc.frequency.setValueAtTime(note.f, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.d);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + note.d + 0.03);
    });
  } catch {
    // Audio is purely an enhancement; never disrupt app flows.
  }
}
