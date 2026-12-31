import { listNameSchema } from '@frigolo/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/TextField';
import { renameList } from '../mutations';
import type { ListItem } from '../queries';

interface RenameListFormProps {
  list: ListItem;
  onClose: () => void;
}

export function RenameListForm({ list, onClose }: RenameListFormProps) {
  // Gardé de l'ouverture : sans saisie, un nom changé entre-temps ailleurs n'est pas écrasé.
  const [initialName] = useState(list.name);
  const [name, setName] = useState(initialName);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const input = useRef<HTMLInputElement>(null);
  const parsed = listNameSchema.safeParse(name);
  const isSaving = status === 'saving';

  useEffect(() => {
    input.current?.select();
    input.current?.focus();
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSaving || !parsed.success) return;
    if (parsed.data === initialName || parsed.data === list.name) {
      onClose();
      return;
    }
    // Le bouton touché se désactive pendant l'écriture : le focus reste dans le champ.
    input.current?.focus();
    setStatus('saving');
    try {
      await renameList(list.id, parsed.data);
      onClose();
    } catch {
      setStatus('failed');
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !isSaving) onClose();
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
      <TextField
        ref={input}
        aria-label="Nom de la liste"
        maxLength={listNameSchema.maxLength ?? undefined}
        autoComplete="off"
        // Le formulaire se ferme après l'écriture : ce qui serait tapé d'ici là serait perdu.
        readOnly={isSaving}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {/* « Enregistrer » d'abord : Tab puis Entrée après le nom enregistre. À l'écran, l'ordre est inversé. */}
      <div className="flex flex-row-reverse gap-2">
        <Button type="submit" disabled={isSaving || !parsed.success}>
          Enregistrer
        </Button>
        <Button variant="secondary" disabled={isSaving} onClick={onClose}>
          Annuler
        </Button>
      </div>
      {status === 'failed' && (
        <p role="alert" className="text-danger">
          La liste n'a pas été enregistrée.
        </p>
      )}
    </form>
  );
}
