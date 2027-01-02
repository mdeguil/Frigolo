import { type RefObject, useLayoutEffect, useRef } from 'react';

/** Appelle `onLeft` quand l'élément quitte la page avec le focus, qui s'y perdrait. */
export function useFocusLeaving(element: RefObject<HTMLElement | null>, onLeft: () => void) {
  const left = useRef(onLeft);
  left.current = onLeft;

  // Un effet de mise en page se défait avant que l'élément soit retiré : le focus se lit encore.
  useLayoutEffect(() => {
    const shown = element.current;
    return () => {
      if (shown?.contains(document.activeElement)) left.current();
    };
  }, [element]);
}
