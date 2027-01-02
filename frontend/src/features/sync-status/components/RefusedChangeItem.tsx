import { useLayoutEffect, useRef } from 'react';
import type { RefusedChange } from '@/data/local-database';
import { Button } from '@/ui/Button';
import { dismissRefusedChange } from '../mutations';

interface RefusedChangeItemProps {
  change: RefusedChange;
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

/** Au-delà, le message ne se lirait plus. */
const MAX_NAMES = 10;

function describeRefusal({ label, reason, items = [] }: RefusedChange): string {
  const lost = items.length > 0 && `Articles non gardés\u00a0: ${listNames(items)}.`;
  // Sans nom, rien à citer.
  if (!label) {
    return lost
      ? `Une liste n'existe plus. ${lost}`
      : "Une modification n'a pas pu être enregistrée.";
  }
  const name = `«\u00a0${label}\u00a0»`;
  if (reason === 'not-found') {
    return `${name} n'existe plus, ou tu n'y as plus accès. ${lost || "Ta modification n'a pas été gardée."}`;
  }
  if (reason === 'list-deleted' && lost) return `${name} a été supprimée. ${lost}`;
  // Sa création a été refusée : c'est toute la liste qui n'est pas gardée.
  if (lost) return `${name} n'a pas pu être enregistrée. ${lost}`;
  return `Une modification de ${name} n'a pas pu être enregistrée.`;
}

function listNames(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES).join(', ');
  const others = names.length - MAX_NAMES;
  return others > 0 ? `${shown} et ${others} autre${others > 1 ? 's' : ''}` : shown;
}
