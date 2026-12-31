import { itemNameSchema, itemQuantitySchema } from '@frigolo/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { DangerButton } from '@/ui/DangerButton';
import { TextField } from '@/ui/TextField';
import type { Draft, EditRequest } from '../hooks/useEditing';
import type { ReportFailure } from '../hooks/useLastFailure';
import { deleteItem, updateItem } from '../mutations';
import type { Item } from '../queries';

interface EditItemFormProps {
  item: Item;
  /** Chaque nouvelle demande montre le formulaire et lui donne le focus. */
  request: EditRequest;
  onClose: () => void;
  onDraftChange: (draft: Draft) => void;
  report: ReportFailure;
}

const NOT_SAVED = "L'article n'a pas été modifié.";
const NOT_DELETED = "L'article n'a pas été supprimé.";

export function EditItemForm({ item, request, onClose, onDraftChange, report }: EditItemFormProps) {
  // Gardé de l'ouverture : un champ non touché n'écrase pas un changement venu d'ailleurs.
  const [initial] = useState({ name: item.name, quantity: item.quantity });
  const [name, setName] = useState(initial.name);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [status, setStatus] = useState<'idle' | 'saving' | 'deleting'>('idle');
  const form = useRef<HTMLFormElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const quantityId = useId();
  const parsedName = itemNameSchema.safeParse(name);
  const parsedQuantity = itemQuantitySchema.safeParse(quantity);
  const hasChanges = name !== initial.name || quantity !== initial.quantity;
  const isDeleting = status === 'deleting';
  // Les boutons restent actifs pour le navigateur : désactivé, celui qui a le focus le perdrait.
  const isBusy = status !== 'idle';
  // De même, un nom vide n'enlève pas « Enregistrer » du clavier : Tab puis Entrée tomberaient sur « Annuler ».
  const canSave = !isBusy && parsedName.success && parsedQuantity.success;

  const shownRequest = useRef<EditRequest>(undefined);
  useEffect(() => {
    if (shownRequest.current === request) return;
    // Le focus ferait défiler une fois pour le champ, puis une autre pour le formulaire.
    nameInput.current?.focus({ preventScroll: true });
    // À l'ouverture seulement : ensuite, une touche remplacerait le texte déjà tapé.
    if (!shownRequest.current) nameInput.current?.select();
    form.current?.scrollIntoView({ block: 'nearest' });
    shownRequest.current = request;
  }, [request]);

  useEffect(
    () => onDraftChange({ hasChanges, isDeleting }),
    [onDraftChange, hasChanges, isDeleting],
  );

  // Le formulaire parti, il n'y a plus rien à refaire.
  useEffect(
    () => () => {
      report(NOT_SAVED, false);
      report(NOT_DELETED, false);
    },
    [report],
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    const isChanged = (field: 'name' | 'quantity', value: string) =>
      value !== initial[field] && value !== item[field];
    const fields = {
      ...(isChanged('name', parsedName.data) && { name: parsedName.data }),
      ...(isChanged('quantity', parsedQuantity.data) && { quantity: parsedQuantity.data }),
    };
    if (Object.keys(fields).length === 0) {
      onClose();
      return;
    }
    setStatus('saving');
    report(NOT_SAVED, false);
    try {
      await updateItem(item.id, fields);
      onClose();
    } catch {
      setStatus('idle');
      report(NOT_SAVED, true);
    }
  }

  async function handleDelete() {
    if (isBusy) return;
    setStatus('deleting');
    report(NOT_DELETED, false);
    try {
      // La ligne part quand la base est relue. D'ici là, le formulaire reste.
      await deleteItem(item.id);
    } catch {
      setStatus('idle');
      report(NOT_DELETED, true);
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !isBusy) onClose();
  }

  return (
    <form
      ref={form}
      aria-label={`Modifier ${item.name}`}
      className="flex min-w-0 flex-1 flex-col gap-3 p-4"
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
    >
      <div className="flex flex-wrap gap-3">
        <div className="flex min-w-0 grow basis-48 flex-col gap-1">
          <label htmlFor={nameId} className="text-sm">
            Article
          </label>
          <TextField
            ref={nameInput}
            id={nameId}
            maxLength={itemNameSchema.maxLength ?? undefined}
            autoComplete="off"
            enterKeyHint="done"
            readOnly={isBusy}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="flex min-w-0 grow basis-24 flex-col gap-1">
          <label htmlFor={quantityId} className="text-sm">
            Quantité
          </label>
          <TextField
            id={quantityId}
            maxLength={itemQuantitySchema.maxLength ?? undefined}
            autoComplete="off"
            enterKeyHint="done"
            readOnly={isBusy}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>
      </div>
      {/* « Supprimer » en dernier : Tab puis Entrée après la quantité enregistre, comme dans la barre d'ajout.
          À l'écran, tout est inversé : il est à gauche, à l'opposé de ✎, et seul sur la dernière ligne quand
          la place manque. Après une hésitation, le doigt posé au même endroit ne supprime rien. */}
      <div className="flex flex-row-reverse flex-wrap gap-2">
        <Button type="submit" aria-disabled={!canSave}>
          Enregistrer
        </Button>
        <Button
          variant="secondary"
          aria-disabled={isBusy}
          onClick={() => {
            if (!isBusy) onClose();
          }}
        >
          Annuler
        </Button>
        <DangerButton className="mr-auto" aria-disabled={isBusy} onPress={handleDelete}>
          Supprimer
        </DangerButton>
      </div>
    </form>
  );
}
