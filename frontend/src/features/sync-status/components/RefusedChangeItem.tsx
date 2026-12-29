import type { RefusalReason } from '@frigolo/shared';
import { useLayoutEffect, useRef } from 'react';
import { Button } from '@/ui/Button';
import { dismissRefusedChange } from '../mutations';

interface RefusedChangeItemProps {
  change: { id: number; label: string; reason: RefusalReason };
  canDismiss: () => boolean;
  /** Le message quitte la page. */
  onLeft: () => void;
  onEmptied: () => void;
}

export function RefusedChangeItem({
  change,
  canDismiss,
  onLeft,
  onEmptied,
}: RefusedChangeItemProps) {
  const item = useRef<HTMLLIElement>(null);
  const emptied = useRef(onEmptied);
  emptied.current = onEmptied;
  const left = useRef(onLeft);
  left.current = onLeft;

  // Le message qui part avec le focus le passe à son voisin. Lu avant qu'il quitte la page.
  useLayoutEffect(() => {
    const element = item.current;
    return () => {
      left.current();
      if (!element?.contains(document.activeElement)) return;
      const neighbour = element.nextElementSibling ?? element.previousElementSibling;
      const button = neighbour?.querySelector('button');
      if (button) button.focus();
      else emptied.current();
    };
  }, []);

  async function handleDismiss() {
    if (!canDismiss()) return;
    // En cas d'échec, le message reste : on peut réessayer.
    await dismissRefusedChange(change.id).catch(() => {});
  }

  return (
    <li ref={item} className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow">
      <p role="alert" className="wrap-anywhere text-danger">
        {describeRefusal(change)}
      </p>
      <div className="flex justify-end">
        <Button variant="secondary" onClick={handleDismiss}>
          J'ai compris
        </Button>
      </div>
    </li>
  );
}

function describeRefusal({ label, reason }: RefusedChangeItemProps['change']) {
  // Sans nom, rien à citer.
  if (!label) return "Une modification n'a pas pu être enregistrée.";
  if (reason === 'not-found') {
    return `«\u00a0${label}\u00a0» n'existe plus, ou tu n'y as plus accès. Ta modification n'a pas été gardée.`;
  }
  return `Une modification de «\u00a0${label}\u00a0» n'a pas pu être enregistrée.`;
}
