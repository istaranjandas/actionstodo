// One delegated listener set gives every control its sound, so components only opt out or pick a variant.
// <button data-sfx="select"> picks a sound, data-sfx="none" silences it (the component plays its own).
import { useEffect } from 'react';
import { startAmbientMusic, stopAmbientMusic } from '../audio/ambientMusic';
import { isAudioUnlocked, onAudioUnlocked, unlockAudio } from '../audio/soundEngine';
import { onMusicPreference, readMusicEnabled } from '../audio/musicPreference';
import { isUiSound, playUiSound } from '../audio/uiSounds';

const CLICKABLE_SELECTOR = 'button, [role="button"], [role="switch"], [role="radio"], a[href], summary, .inline-add-row, .chip-date-input';
const HOVER_SELECTOR = [
  '.slate-expander',
  '.post-label',
  '.next-up',
  '.system-trigger',
  '.system-action',
  '.segmented-option',
  '.slate-back',
  '.slate-date',
  '.slate-stat.is-toggle',
  '.task-open-btn',
  '.quick-add-save-btn',
  '.toolbar-btn',
  '.week-nav-btn',
  '.week-today-btn',
  '.grid-slot-btn',
  '.duration-pill',
  '.inline-add-row',
  '.day-card-add'
].join(', ');
// Rows and day cards are swept past in bulk, so they get the quieter, more widely spaced tick
const SOFT_HOVER_SELECTOR = '.task-row, .day-card';
const ANY_HOVER_SELECTOR = `${HOVER_SELECTOR}, ${SOFT_HOVER_SELECTOR}, ${CLICKABLE_SELECTOR}, .lp-stop, [role="checkbox"], [role="option"], [role="tab"], [role="menuitem"]`;
const NAVIGATION_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

function closestElement(target: EventTarget | null, selector: string): HTMLElement | null {
  return target instanceof Element ? (target.closest(selector) as HTMLElement | null) : null;
}

// Anything not matched by a selector still ticks if it is styled as clickable.
// The cursor inherits, so climb to the outermost pointer element: moving between its children stays one hover.
function pointerStyledElement(target: EventTarget | null): HTMLElement | null {
  let node = target instanceof HTMLElement ? target : target instanceof Element ? target.parentElement : null;
  let found: HTMLElement | null = null;
  for (let depth = 0; node && node !== document.body && depth < 8; depth++, node = node.parentElement) {
    if (getComputedStyle(node).cursor === 'pointer') found = node;
    else if (found) break;
  }
  return found;
}

function hoverTarget(target: EventTarget | null): HTMLElement | null {
  return closestElement(target, ANY_HOVER_SELECTOR) ?? pointerStyledElement(target);
}

function isDisabled(element: HTMLElement): boolean {
  return element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true';
}

export function useUiSounds(): void {
  useEffect(() => {
    let hoveredElement: HTMLElement | null = null;
    let isKeyboardNavigating = false;

    // The switch goes down on press, like a real key; the click that follows plays its release
    const handlePointerDown = (event: PointerEvent) => {
      isKeyboardNavigating = false;
      unlockAudio();
      if (event.button !== 0) return;
      const element = closestElement(event.target, CLICKABLE_SELECTOR) ?? pointerStyledElement(event.target);
      if (element && !isDisabled(element)) playUiSound('press');
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      unlockAudio();
      if (NAVIGATION_KEYS.has(event.key)) isKeyboardNavigating = true;
    };

    // Capture phase: many controls stop propagation, and their sound should still play
    const handleClick = (event: MouseEvent) => {
      const element = closestElement(event.target, CLICKABLE_SELECTOR);
      if (!element || isDisabled(element)) return;
      const variant = element.dataset.sfx;
      // Keyboard and programmatic clicks had no pointer press, so the key goes down here first
      if (event.detail === 0) playUiSound('press');
      if (variant === 'none') return;
      if (isUiSound(variant)) playUiSound(variant);
      else if (element.classList.contains('chip-date-input')) playUiSound('open');
      else playUiSound('click');
    };

    const handlePointerOver = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      // Dragging a task over rows and cards stays silent until the drop lands
      if (document.body.classList.contains('is-dragging-task')) return;
      const element = hoverTarget(event.target);
      if (element === hoveredElement) return;
      hoveredElement = element;
      if (!element || isDisabled(element)) return;
      playUiSound(element.matches(SOFT_HOVER_SELECTOR) ? 'hoverRow' : 'hover');
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (!isKeyboardNavigating) return;
      const element = closestElement(event.target, `${ANY_HOVER_SELECTOR}, ${CLICKABLE_SELECTOR}, input, [tabindex]`);
      if (element) playUiSound(element.matches(SOFT_HOVER_SELECTOR) ? 'hoverRow' : 'hover');
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('click', handleClick, true);
    document.addEventListener('pointerover', handlePointerOver);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('pointerover', handlePointerOver);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, []);

  // Ambient music plays once a gesture unlocks audio, only while the tab is visible,
  // and only if the user has not switched it off in settings
  useEffect(() => {
    const syncWithVisibility = () => {
      if (readMusicEnabled() && document.visibilityState === 'visible' && isAudioUnlocked()) startAmbientMusic();
      else stopAmbientMusic();
    };
    syncWithVisibility();
    const stopListeningForUnlock = onAudioUnlocked(syncWithVisibility);
    const stopListeningForPreference = onMusicPreference(syncWithVisibility);
    document.addEventListener('visibilitychange', syncWithVisibility);
    return () => {
      stopListeningForUnlock();
      stopListeningForPreference();
      document.removeEventListener('visibilitychange', syncWithVisibility);
      stopAmbientMusic();
    };
  }, []);
}
