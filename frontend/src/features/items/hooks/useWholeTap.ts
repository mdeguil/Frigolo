import { type MouseEvent, useEffect, useLayoutEffect, useRef } from 'react';

/** Comme pour un second appui au même endroit (`useIgnoreRepeatedTap`). */
const SETTLE_DELAY = 500;

interface Start {
  /** Ce qui a reçu l'appui. `null` : le vide, ou un titre. */
  part: Element | null;
  /** Le bloc vraiment sous le doigt : Chromium attire un appui vers un bouton ou une étiquette proche. */
  block: Element | null;
  time: number;
}

/** La plus petite partie qui répond : un bouton, une étiquette, sinon la ligne. */
const partOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('button, label, li') : null;

/** Une ligne, ou la question de « Vider ». */
const blockOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('li, fieldset') : null;

/**
 * À poser autour des lignes : un appui ne compte que s'il touche ce que la personne visait.
 * - Il finit là où il a commencé. Une synchro peut faire monter ou descendre les articles entre les deux, et
 *   Chromium donne alors le clic à ce qui est arrivé sous le doigt.
 * - Il ne quitte pas le bloc touché.
 * - Il ne suit pas de trop près l'ouverture ou la fermeture de `opened`, qui pousse les lignes ailleurs.
 */
export function useWholeTap(opened: readonly unknown[]) {
  /** L'appui en cours. Absent sans début connu. */
  const pressed = useRef<Start>(undefined);
  /** L'appui qui a donné le clic en cours. */
  const clicked = useRef<Start>(undefined);

  const lastOpened = useRef(opened);
  const movedAt = useRef(Number.NEGATIVE_INFINITY);
  useLayoutEffect(() => {
    if (opened.some((value, index) => value !== lastOpened.current[index])) {
      movedAt.current = performance.now();
    }
    lastOpened.current = opened;
  });

  // Sur le document : un appui peut commencer ou finir hors des lignes, dans le vide ou sur un titre.
  useEffect(() => {
    function begin({ button, target, clientX, clientY }: PointerEvent) {
      const block = blockOf(document.elementFromPoint(clientX, clientY));
      pressed.current =
        button === 0 ? { part: partOf(target), block, time: performance.now() } : undefined;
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
    const start = clicked.current;
    // Sans début, le clic vient d'un lecteur d'écran, ou va de l'étiquette à sa case. `detail` vaut 0 au
    // clavier.
    if (event.detail === 0 || start === undefined) return;
    const isSettled = start.time - movedAt.current >= SETTLE_DELAY;
    const isSameBlock = start.block === null || start.block === blockOf(event.target);
    if (isSettled && isSameBlock && start.part === partOf(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return { onClickCapture };
}
