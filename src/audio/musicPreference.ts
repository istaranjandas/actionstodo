// Whether the ambient soundtrack may play. On by default; the choice is kept on this device.
export const MUSIC_KEY = 'actionstodo_ambient_music';

const listeners = new Set<(on: boolean) => void>();

let enabled = (() => {
  try {
    return localStorage.getItem(MUSIC_KEY) !== 'off';
  } catch {
    return true;
  }
})();

export function readMusicEnabled(): boolean {
  return enabled;
}

export function setMusicEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off');
  } catch {
    // Storage can be blocked (private mode); the switch still holds for this visit
  }
  listeners.forEach(listener => listener(on));
}

export function onMusicPreference(listener: (on: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
