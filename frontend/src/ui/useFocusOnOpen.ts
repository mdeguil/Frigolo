import { type RefObject, useEffect } from 'react';

/** Le titre d'un écran qui s'ouvre prend le focus, sauf pendant une saisie : le clavier s'y fermerait. */
export function useFocusOnOpen(title: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!(document.activeElement instanceof HTMLInputElement)) title.current?.focus();
  }, [title]);
}
