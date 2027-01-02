import { type MouseEvent, useRef } from 'react';

const DELAY = 500;
const DISTANCE = 24;

interface Tap {
  time: number;
  x: number;
  y: number;
  /** La case qui va être cliquée à son tour, après son étiquette. */
  labelled: HTMLElement | null;
}

/**
 * À poser autour de toute l'app : un second appui au même endroit est ignoré, qu'il tombe sur le
 * même élément ou sur celui apparu à sa place. `event.detail` ne suffit pas à le reconnaître : WebKit
 * rend 1 pour les deux appuis d'un doigt.
 */
export function useIgnoreRepeatedTap(): { onClickCapture: (event: MouseEvent) => void } {
  const last = useRef<Tap>(undefined);

  function onClickCapture(event: MouseEvent) {
    const { clientX: x, clientY: y, target } = event;
    // Pas de position : le clavier, ou le clic relayé à la case par WebKit ou par l'app. Il n'est alors plus
    // attendu.
    if (event.detail === 0) {
      if (last.current?.labelled === target) last.current.labelled = null;
      return;
    }
    // `performance.now()` ne recule jamais, contrairement à l'horloge de l'appareil.
    const time = performance.now();
    const previous = last.current;
    const isRecent = previous !== undefined && time - previous.time < DELAY;
    // Le clic relayé à la case prolonge l'appui sur l'étiquette, sans le remplacer. Une seule fois :
    // un appui de plus sur la case est ignoré.
    if (isRecent && previous.labelled === target) {
      previous.labelled = null;
      return;
    }
    if (isRecent && Math.hypot(x - previous.x, y - previous.y) <= DISTANCE) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const label = target instanceof Element ? target.closest('label') : null;
    const control = label?.control ?? null;
    // Touchée elle-même, une case placée dans son étiquette ne recevra pas de second clic.
    last.current = { time, x, y, labelled: control === target ? null : control };
  }

  return { onClickCapture };
}
