import { type MouseEvent, type PointerEvent, useRef } from 'react';

const rowOf = (target: EventTarget) => (target instanceof Element ? target.closest('li') : null);

/**
 * À poser autour des lignes : un appui ne compte que s'il finit sur la ligne où il a commencé. Une synchro
 * peut faire monter ou descendre les articles entre les deux, et Chromium donne alors le clic à celui
 * arrivé sous le doigt.
 */
export function useWholeTap() {
  const pressed = useRef<Element | null>(null);

  return {
    onPointerDownCapture: ({ target }: PointerEvent) => {
      pressed.current = rowOf(target);
    },
    onPointerCancelCapture: () => {
      pressed.current = null;
    },
    onClickCapture: (event: MouseEvent) => {
      // Sans début connu, le clic vient d'un lecteur d'écran, ou va de l'étiquette à sa case. `detail`
      // vaut 0 au clavier.
      const isTap = event.detail !== 0 && pressed.current !== null;
      if (isTap && pressed.current !== rowOf(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      pressed.current = null;
    },
  };
}
