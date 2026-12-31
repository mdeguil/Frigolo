import { type MouseEvent, useLayoutEffect, useRef } from 'react';
import { useSettled } from '@/ui/useSettled';
import { checkboxId } from '../checkbox-id';
import type { Item } from '../queries';

interface ItemRowProps {
  item: Item;
  /** Arrivé après l'ouverture de l'écran. */
  isNew: boolean;
  onCheck: (inCart: boolean) => void;
  /** La ligne part avec le focus. */
  onRemoved: () => void;
}

/**
 * Un appui coche sans donner le focus à la case : le navigateur ferait défiler l'écran pour la montrer, et
 * l'appui suivant tomberait sur une autre ligne.
 */
function checkWithoutFocus(event: MouseEvent<HTMLLabelElement>) {
  const { control } = event.currentTarget;
  // Sur la case : le clavier, ou le clic envoyé ci-dessous.
  if (event.target === control) return;
  event.preventDefault();
  control?.click();
}

export function ItemRow({ item, isNew, onCheck, onRemoved }: ItemRowProps) {
  // Envoyé aussitôt, un nouvel article ne montre pas son repère pour le retirer.
  const showsPending = useSettled(item.pending, isNew ? false : item.pending);
  const row = useRef<HTMLLIElement>(null);

  const removed = useRef(onRemoved);
  removed.current = onRemoved;

  // Lu avant que la ligne quitte la page, où le focus se perd.
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      if (element?.contains(document.activeElement)) removed.current();
    };
  }, []);

  return (
    <li ref={row} className="flex scroll-mb-add-bar">
      {/* `touch-manipulation` : deux appuis rapides ne zooment pas. */}
      <label
        onClickCapture={checkWithoutFocus}
        className="flex min-h-touch min-w-0 flex-1 cursor-pointer touch-manipulation select-none items-center gap-3 rounded-card px-4 py-2 has-focus-visible:outline-2 has-focus-visible:outline-primary has-focus-visible:-outline-offset-2"
      >
        {/* `pointer-events-none` : l'étiquette reçoit tous les appuis. Chromium attirerait ceux d'un doigt
            vers la case de la ligne voisine. */}
        <input
          id={checkboxId(item.id)}
          type="checkbox"
          className="pointer-events-none size-6 shrink-0 scroll-mb-add-bar accent-primary outline-none"
          checked={item.inCart}
          onChange={(event) => onCheck(event.target.checked)}
        />{' '}
        {/* Une longue quantité passe sous le nom, au lieu de l'écraser. */}
        <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
          <span
            className={`min-w-0 grow basis-1/2 wrap-anywhere ${item.inCart ? 'text-ink-muted line-through' : ''}`}
          >
            {item.name}
          </span>{' '}
          {item.quantity && (
            <span className="min-w-0 text-ink-muted wrap-anywhere">{item.quantity}</span>
          )}
        </span>{' '}
        {/* Sa place est toujours prise : rien ne bouge quand il apparaît. */}
        <span data-testid="pending-mark" className="w-3 shrink-0">
          {showsPending && (
            <>
              <span
                aria-hidden="true"
                className="block size-3 rounded-full border-2 border-ink-muted border-dotted"
              />
              <span className="sr-only">Pas encore envoyé</span>
            </>
          )}
        </span>
      </label>
    </li>
  );
}
