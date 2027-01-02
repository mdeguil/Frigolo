import { itemNameSchema, itemQuantitySchema } from '@frigolo/shared';
import { type FormEvent, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/TextField';
import { addItem } from '../mutations';

interface NewItemFormProps {
  listId: string;
  onAdded: (id: string) => void;
  /** `false` à chaque essai, puis `true` s'il échoue. */
  onFailedChange: (hasFailed: boolean) => void;
}

/** Ce qui a été tapé pendant l'écriture reste, sans le texte enregistré s'il est encore devant. */
function withoutSaved(current: string, saved: string) {
  return current.startsWith(saved) ? current.slice(saved.length) : current;
}

export function NewItemForm({ listId, onAdded, onFailedChange }: NewItemFormProps) {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [isSaving, setSaving] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const quantityId = useId();
  const canAdd =
    !isSaving &&
    itemNameSchema.safeParse(name).success &&
    itemQuantitySchema.safeParse(quantity).success;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canAdd) return;
    // Tout de suite : après l'attente, un téléphone ne rouvrirait pas le clavier.
    nameInput.current?.focus();
    setSaving(true);
    onFailedChange(false);
    try {
      const id = await addItem(listId, { name, quantity });
      setName((current) => withoutSaved(current, name));
      setQuantity((current) => withoutSaved(current, quantity));
      onAdded(id);
    } catch {
      onFailedChange(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="flex items-end gap-2" onSubmit={handleSubmit}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={nameId} className="text-sm">
          Nouvel article
        </label>
        {/* « Entrée » ajoute : sans `enterKeyHint`, Android passerait au champ suivant. */}
        <TextField
          ref={nameInput}
          id={nameId}
          maxLength={itemNameSchema.maxLength ?? undefined}
          autoComplete="off"
          enterKeyHint="done"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex w-24 shrink-0 flex-col gap-1">
        <label htmlFor={quantityId} className="text-sm">
          Quantité
        </label>
        <TextField
          id={quantityId}
          maxLength={itemQuantitySchema.maxLength ?? undefined}
          autoComplete="off"
          enterKeyHint="done"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </div>
      <Button
        type="submit"
        className="min-w-touch shrink-0 text-xl"
        aria-label="Ajouter"
        disabled={!canAdd}
      >
        <span aria-hidden="true">+</span>
      </Button>
    </form>
  );
}
