import { type RefObject, useEffect, useRef } from 'react';

const DELAY = 500;

interface Place {
  x: number;
  y: number;
  since: number;
}

/** Le même objet tant que l'élément n'a pas bougé dans l'écran. */
function look(element: HTMLElement | null, last: Place | undefined): Place | undefined {
  if (!element) return undefined;
  const { x, y } = element.getBoundingClientRect();
  return last?.x === x && last.y === y ? last : { x, y, since: performance.now() };
}

/**
 * Dit si un élément est au même endroit de l'écran depuis 500 ms. Sinon, un appui visait ce qui était là avant
 * lui : un message, une synchro ou un défilement a pu l'amener sous le doigt.
 */
export function useSteady(element: RefObject<HTMLElement | null>): () => boolean {
  const place = useRef<Place>(undefined);

  // À chaque image : rien d'autre ne prévient de tout ce qui peut le déplacer.
  useEffect(() => {
    let frame = requestAnimationFrame(function watch() {
      place.current = look(element.current, place.current);
      frame = requestAnimationFrame(watch);
    });
    return () => cancelAnimationFrame(frame);
  }, [element]);

  return () => {
    place.current = look(element.current, place.current);
    return place.current !== undefined && performance.now() - place.current.since >= DELAY;
  };
}
