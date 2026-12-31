import { type MouseEvent, useEffect, useRef } from 'react';

/** La ligne où un appui a commencé, `null` hors d'une ligne, `undefined` sans début connu. */
type Start = Element | null | undefined;

const rowOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('li') : null;

/**
 * À poser autour des lignes : un appui ne compte que s'il finit sur la ligne où il a commencé. Une synchro
 * peut faire monter ou descendre les articles entre les deux, et Chromium donne alors le clic à celui
 * arrivé sous le doigt.
 */
export function useWholeTap() {
  /** L'appui en cours. */
  const pressed = useRef<Start>(undefined);
  /** L'appui qui a donné le clic en cours. */
  const clicked = useRef<Start>(undefined);

  // Sur le document : un appui peut commencer ou finir hors des lignes, dans le vide ou sur un titre.
  useEffect(() => {
    function begin({ button, target }: PointerEvent) {
      pressed.current = button === 0 ? rowOf(target) : undefined;
    }
    // L'appui est devenu un défilement.
    function cancel() {
      pressed.current = undefined;
    }
    function end() {
      clicked.current = pressed.current;
      pressed.current = undefined;
    }
    document.addEventListener('pointerdown', begin, true);
    document.addEventListener('pointercancel', cancel, true);
    document.addEventListener('click', end, true);
    return () => {
      document.removeEventListener('pointerdown', begin, true);
      document.removeEventListener('pointercancel', cancel, true);
      document.removeEventListener('click', end, true);
    };
  }, []);

  // Ici et non sur le document : la garde contre les doubles appuis voit d'abord le clic, et le retient.
  function onClickCapture(event: MouseEvent) {
    // Sans début, le clic vient d'un lecteur d'écran, ou va de l'étiquette à sa case. `detail` vaut 0 au
    // clavier.
    const isTap = event.detail !== 0 && clicked.current !== undefined;
    if (!isTap || clicked.current === rowOf(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return { onClickCapture };
}
