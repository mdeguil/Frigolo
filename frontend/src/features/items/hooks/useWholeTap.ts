import { type MouseEvent, useEffect, useLayoutEffect, useRef } from 'react';

/** Comme pour un second appui au même endroit (`useIgnoreRepeatedTap`). */
const OPENING_DELAY = 500;
/** Personne ne voit une ligne changer de place, ne la vise et ne la touche en moins de temps. */
const MOVE_DELAY = 300;

interface Start {
  /** Ce qui a reçu l'appui. `null` : le vide, ou un titre. */
  part: Element | null;
  /** Le bloc vraiment sous le doigt : Chromium attire un appui vers un bouton ou une étiquette proche. */
  block: Element | null;
  /** Commencé trop tôt après une ouverture ou une fermeture. */
  followsOpening: boolean;
  /** Commencé trop tôt après un déplacement : il visait ce qui était là avant. */
  followsMove: boolean;
}

/** La plus petite partie qui répond : un bouton, une étiquette, sinon la ligne. */
const partOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('button, label, li') : null;

/** Une ligne, ou la question de « Vider ». */
const blockOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('li, fieldset') : null;

/** Une valeur est partie, ou une autre a pris sa place. Ce qui s'ajoute après les autres ne change rien. */
const hasChanged = (before: readonly unknown[], after: readonly unknown[]) =>
  before.some((value, index) => value !== after[index]);

/**
 * À poser autour des lignes : un appui ne compte que s'il touche ce que la personne visait.
 * - Il finit là où il a commencé. Une synchro peut faire monter ou descendre les articles entre les deux, et
 *   Chromium donne alors le clic à ce qui est arrivé sous le doigt.
 * - Il ne quitte pas le bloc touché.
 * - Il ne suit pas de trop près l'ouverture ou la fermeture de `opened`, qui pousse les lignes ailleurs.
 * - Il ne suit pas de trop près un déplacement dans `shown`, ce qui est montré de haut en bas : la fin de
 *   l'attente de `usePlacement`, un ajout, un autre appareil. Le doigt était déjà parti vers l'ancienne place.
 */
export function useWholeTap(opened: readonly unknown[], shown: readonly string[]) {
  /** L'appui en cours. Absent sans début connu. */
  const pressed = useRef<Start>(undefined);
  /** L'appui qui a donné le clic en cours. */
  const clicked = useRef<Start>(undefined);

  const last = useRef({ opened, shown });
  const openedAt = useRef(Number.NEGATIVE_INFINITY);
  const movedAt = useRef(Number.NEGATIVE_INFINITY);
  useLayoutEffect(() => {
    if (hasChanged(last.current.opened, opened)) openedAt.current = performance.now();
    if (hasChanged(last.current.shown, shown)) movedAt.current = performance.now();
    last.current = { opened, shown };
  });

  // Sur le document : un appui peut commencer ou finir hors des lignes, dans le vide ou sur un titre.
  useEffect(() => {
    function begin({ button, target, clientX, clientY }: PointerEvent) {
      if (button !== 0) {
        pressed.current = undefined;
        return;
      }
      const time = performance.now();
      pressed.current = {
        part: partOf(target),
        block: blockOf(document.elementFromPoint(clientX, clientY)),
        followsOpening: time - openedAt.current < OPENING_DELAY,
        followsMove: time - movedAt.current < MOVE_DELAY,
      };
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

  // L'appui refusé ne donne pas le focus à ✎, et ne le prend pas à une saisie. Après une ouverture, un champ du
  // formulaire peut, lui, être touché tout de suite.
  function onMouseDownCapture(event: MouseEvent) {
    if (pressed.current?.followsMove) event.preventDefault();
  }

  // Ici et non sur le document : la garde contre les doubles appuis voit d'abord le clic, et le retient.
  function onClickCapture(event: MouseEvent) {
    const start = clicked.current;
    // Sans début, le clic vient d'un lecteur d'écran, ou va de l'étiquette à sa case. `detail` vaut 0 au
    // clavier.
    if (event.detail === 0 || start === undefined) return;
    const isSettled = !start.followsOpening && !start.followsMove;
    const isSameBlock = start.block === null || start.block === blockOf(event.target);
    if (isSettled && isSameBlock && start.part === partOf(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return { onMouseDownCapture, onClickCapture };
}
