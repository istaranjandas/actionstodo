// Interface sounds: short, quiet and tonally related so the console feels like one instrument
import { getEffectsOutput, playNoise, playTone } from './soundEngine';
import type { AudioOutput } from './soundEngine';

export type UiSound = 'hover' | 'hoverRow' | 'press' | 'click' | 'select' | 'dateStep' | 'open' | 'close' | 'toggleOn' | 'toggleOff' | 'add' | 'complete' | 'reopen' | 'remove' | 'drop' | 'travel';

// The same sound fired twice inside this window is one gesture, not two
// Rows get a longer guard so sweeping the pointer down a mission log ticks, rather than buzzes
const REPEAT_GUARD_MS: Partial<Record<UiSound, number>> = { hover: 45, hoverRow: 90, press: 30, dateStep: 45, drop: 120, complete: 120, travel: 400 };
const DEFAULT_REPEAT_GUARD_MS = 35;
const lastPlayedAt = new Map<UiSound, number>();

// A few percent of pitch drift per hit, so repeated ticks feel physical rather than sampled
const drift = (spread = 0.03) => 1 + (Math.random() * 2 - 1) * spread;

// A struck-part click: an air transient, a short pitched ping and its inharmonic overtone (like a small metal tab)
function tick(output: AudioOutput, at: number, pitch: number, weight = 1) {
  const f = pitch * drift();
  playNoise(output, { startAt: at, duration: 0.006, gain: 0.07 * weight, filterType: 'highpass', frequency: 5200, q: 0.7, attack: 0.0005 });
  playTone(output, { frequency: f, startAt: at, duration: 0.026, gain: 0.06 * weight, attack: 0.0006 });
  playTone(output, { frequency: f * 2.76, startAt: at, duration: 0.011, gain: 0.02 * weight, attack: 0.0005 });
}

// Switch going down: a crisp contact snap over a short damped thock, like a premium mechanical key
function pressDown(output: AudioOutput, at: number, weight = 1) {
  playNoise(output, { startAt: at, duration: 0.008, gain: 0.2 * weight, frequency: 2200, q: 1.2, attack: 0.0005 });
  playTone(output, { frequency: 1500 * drift(), startAt: at, duration: 0.02, gain: 0.07 * weight, attack: 0.0006 });
  playTone(output, { frequency: 210 * drift(0.04), glideTo: 120, startAt: at, duration: 0.045, gain: 0.2 * weight, attack: 0.001 });
}

// Switch coming back up: lighter and brighter than the press
function snapUp(output: AudioOutput, at: number, weight = 1) {
  playNoise(output, { startAt: at, duration: 0.005, gain: 0.14 * weight, filterType: 'highpass', frequency: 3800, q: 0.8, attack: 0.0004 });
  playTone(output, { frequency: 3100 * drift(), startAt: at, duration: 0.016, gain: 0.06 * weight, attack: 0.0005 });
}

const SOUND_DESIGNS: Record<UiSound, (output: AudioOutput, at: number) => void> = {
  // Pointer lands on anything clickable: a small, bright tactile tick
  hover(output, at) {
    tick(output, at, 2350);
  },
  // Rows and day cards are swept past in bulk: the same tick, lower and softer
  hoverRow(output, at) {
    tick(output, at, 1900, 0.65);
  },
  press(output, at) {
    pressDown(output, at);
  },
  click(output, at) {
    snapUp(output, at);
  },
  // Picking an option: the release snap plus a short woody tock
  select(output, at) {
    snapUp(output, at, 0.8);
    playTone(output, { frequency: 880 * drift(0.02), glideTo: 760, startAt: at + 0.004, duration: 0.05, type: 'triangle', gain: 0.09, attack: 0.001 });
  },
  // One notch along the timeline: a two-tooth ratchet detent
  dateStep(output, at) {
    tick(output, at, 2700, 0.9);
    tick(output, at + 0.018, 2200, 0.7);
  },
  open(output, at) {
    playNoise(output, { startAt: at, duration: 0.16, gain: 0.07, frequency: 700, sweepTo: 2800, q: 0.9, attack: 0.03 });
    playTone(output, { frequency: 440, glideTo: 660, startAt: at, duration: 0.14, gain: 0.06, attack: 0.02 });
  },
  close(output, at) {
    playNoise(output, { startAt: at, duration: 0.13, gain: 0.06, frequency: 2400, sweepTo: 600, q: 0.9, attack: 0.02 });
    playTone(output, { frequency: 620, glideTo: 392, startAt: at, duration: 0.12, gain: 0.05, attack: 0.015 });
  },
  toggleOn(output, at) {
    snapUp(output, at, 0.7);
    playTone(output, { frequency: 523.25, startAt: at, duration: 0.07, type: 'triangle', gain: 0.1 });
    playTone(output, { frequency: 783.99, startAt: at + 0.05, duration: 0.12, type: 'triangle', gain: 0.1 });
  },
  toggleOff(output, at) {
    snapUp(output, at, 0.7);
    playTone(output, { frequency: 783.99, startAt: at, duration: 0.07, type: 'triangle', gain: 0.09 });
    playTone(output, { frequency: 523.25, startAt: at + 0.05, duration: 0.12, type: 'triangle', gain: 0.08 });
  },
  add(output, at) {
    snapUp(output, at, 0.8);
    playNoise(output, { startAt: at, duration: 0.12, gain: 0.04, frequency: 1200, sweepTo: 4200, q: 0.8, attack: 0.02 });
    playTone(output, { frequency: 659.25, startAt: at + 0.02, duration: 0.09, type: 'triangle', gain: 0.12 });
    playTone(output, { frequency: 987.77, startAt: at + 0.08, duration: 0.18, type: 'triangle', gain: 0.11 });
  },
  // Mission complete: a two-note ascending chime (root, then the fifth), each with soft octave and twelfth partials
  complete(output, at) {
    snapUp(output, at, 0.6);
    [[659.25, 0.02, 0.5], [987.77, 0.13, 0.75]].forEach(([frequency, offset, duration]) => {
      playTone(output, { frequency, startAt: at + offset, duration, type: 'triangle', gain: 0.16, attack: 0.006 });
      playTone(output, { frequency: frequency * 2, startAt: at + offset, duration: duration * 0.75, gain: 0.035, attack: 0.006 });
      playTone(output, { frequency: frequency * 3, startAt: at + offset, duration: duration * 0.4, gain: 0.012, attack: 0.006 });
    });
  },
  reopen(output, at) {
    snapUp(output, at, 0.7);
    playTone(output, { frequency: 466.16, glideTo: 349.23, startAt: at, duration: 0.16, type: 'triangle', gain: 0.09 });
  },
  remove(output, at) {
    playNoise(output, { startAt: at, duration: 0.1, gain: 0.08, filterType: 'lowpass', frequency: 1400, sweepTo: 300, q: 0.7 });
    playTone(output, { frequency: 280, glideTo: 110, startAt: at, duration: 0.18, gain: 0.16 });
  },
  // Camera flight between views: a long airy swell with a soft rising tone underneath
  travel(output, at) {
    playNoise(output, { startAt: at, duration: 0.9, gain: 0.05, frequency: 320, sweepTo: 1500, q: 0.7, attack: 0.25 });
    playTone(output, { frequency: 196, glideTo: 293.66, startAt: at + 0.05, duration: 0.8, type: 'triangle', gain: 0.045, attack: 0.3 });
  },
  // Confirmation lock: a heavy seat, then a metallic latch snapping shut and a short confirm blip
  drop(output, at) {
    playTone(output, { frequency: 140, glideTo: 78, startAt: at, duration: 0.09, gain: 0.28, attack: 0.002 });
    playNoise(output, { startAt: at, duration: 0.05, gain: 0.07, filterType: 'lowpass', frequency: 800, q: 0.7, attack: 0.002 });
    playNoise(output, { startAt: at + 0.045, duration: 0.022, gain: 0.13, filterType: 'highpass', frequency: 3200, q: 0.9, attack: 0.001 });
    playTone(output, { frequency: 1318.5, startAt: at + 0.05, duration: 0.05, type: 'square', gain: 0.022, attack: 0.002 });
  }
};

export function playUiSound(sound: UiSound): void {
  const now = performance.now();
  const guard = REPEAT_GUARD_MS[sound] ?? DEFAULT_REPEAT_GUARD_MS;
  if (now - (lastPlayedAt.get(sound) ?? -Infinity) < guard) return;
  const output = getEffectsOutput();
  if (!output) return;
  lastPlayedAt.set(sound, now);
  SOUND_DESIGNS[sound](output, output.context.currentTime + 0.005);
}

// Named entry points for components that trigger sounds directly
export const playHover = () => playUiSound('hover');
export const playSelect = () => playUiSound('select');
export const playDateStep = () => playUiSound('dateStep');
export const playDrop = () => playUiSound('drop');
export const playComplete = () => playUiSound('complete');

export function isUiSound(value: string | undefined): value is UiSound {
  return Boolean(value && value in SOUND_DESIGNS);
}
