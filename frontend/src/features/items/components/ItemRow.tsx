import { type MouseEvent, type ReactNode, useEffect, useRef } from 'react';
import { PencilIcon } from '@/ui/PencilIcon';
import { useFocusLeaving } from '@/ui/useFocusLeaving';
import { useSettled } from '@/ui/useSettled';
import { checkboxId } from '../checkbox-id';
import type { Item } from '../queries';

interface ItemRowProps {
  item: Item;
  /** Arrivé après l'ouverture de l'écran. */
  isNew: boolean;
  /** Prend la place de la ligne pendant une modification. */
  form: ReactNode;
  onCheck: (inCart: boolean) => void;
  onEdit: () => void;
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

export function ItemRow({ item, isNew, form, onCheck, onEdit, onRemoved }: ItemRowProps) {
  // Envoyé aussitôt, un nouvel article ne montre pas son repère pour le retirer.
  const showsPending = useSettled(item.pending, isNew ? false : item.pending);
  const row = useRef<HTMLLIElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const isEditing = Boolean(form);

  useFocusLeaving(row, onRemoved);

  // Le formulaire fermé, le focus revient à ✎. Une écriture lente a pu laisser le temps d'aller ailleurs.
  const wasEditing = useRef(isEditing);
  useEffect(() => {
    if (wasEditing.current && !isEditing && document.activeElement === document.body) {
      editButton.current?.focus({ preventScroll: true });
    }
    wasEditing.current = isEditing;
  }, [isEditing]);

  if (form) {
    return (
      <li ref={row} className="flex">
        {form}
      </li>
    );
  }

  return (
    <li ref={row} className="flex">
      <label
        onClickCapture={checkWithoutFocus}
        className="flex min-h-touch min-w-0 flex-1 cursor-pointer select-none items-center gap-3 py-2 pl-4 has-focus-visible:rounded-card has-focus-visible:outline-2 has-focus-visible:outline-primary has-focus-visible:-outline-offset-2"
      >
        {/* `pointer-events-none` : l'étiquette reçoit tous les appuis. Chromium attirerait ceux d'un doigt
            vers la case de la ligne voisine. */}
        <input
          id={checkboxId(item.id)}
          type="checkbox"
          className="pointer-events-none size-6 shrink-0 accent-primary outline-none"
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
      {/* Toute la hauteur de la ligne, et des coins arrondis seulement autour du focus : aucun appui ne tombe
          entre les deux. */}
      <button
        ref={editButton}
        type="button"
        aria-label={`Modifier ${item.name}`}
        onClick={onEdit}
        className="flex min-h-touch w-touch shrink-0 items-center justify-center text-primary focus-visible:rounded-card focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
      >
        <PencilIcon />
      </button>
    </li>
  );
}
