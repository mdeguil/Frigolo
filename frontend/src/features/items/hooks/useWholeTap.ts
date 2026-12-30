import { type RefObject, useEffect } from 'react';

const rowOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('li') : null;

/**
 * Un appui ne compte que s'il finit sur la ligne où il a commencé. Une synchro peut faire monter ou
 * descendre les articles entre les deux, et Chromium donne alors le clic à celui arrivé sous le doigt.
 * `rows` : ce qui contient les lignes.
 */
export function useWholeTap(rows: RefObject<HTMLElement | null>) {
  useEffect(() => {
    /** La ligne où l'appui a commencé, `null` hors d'une ligne, `undefined` sans début connu. */
    let start: Element | null | undefined;

    function begin({ target }: Event) {
      start = rowOf(target);
    }
    // L'appui est devenu un défilement.
    function cancel() {
      start = undefined;
    }
    function end(event: MouseEvent) {
      const from = start;
      start = undefined;
      const row = rowOf(event.target);
      // Sans début, le clic vient d'un lecteur d'écran, ou va de l'étiquette à sa case. `detail` vaut 0 au
      // clavier.
      if (event.detail === 0 || from === undefined || from === row) return;
      if (!row || !rows.current?.contains(row)) return;
      event.preventDefault();
      event.stopPropagation();
    }

    // Sur le document : l'appui peut commencer hors des lignes, dans le vide ou sur un titre.
    document.addEventListener('pointerdown', begin, true);
    document.addEventListener('pointercancel', cancel, true);
    document.addEventListener('click', end, true);
    return () => {
      document.removeEventListener('pointerdown', begin, true);
      document.removeEventListener('pointercancel', cancel, true);
      document.removeEventListener('click', end, true);
    };
  }, [rows]);
}
