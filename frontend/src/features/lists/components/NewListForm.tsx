import { listNameSchema } from '@frigolo/shared';
import { type FormEvent, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/TextField';
import { createList } from '../mutations';

export function NewListForm() {
  const [name, setName] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const canCreate = status !== 'saving' && listNameSchema.safeParse(name).success;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canCreate) return;
    // Tout de suite : après l'attente, un téléphone ne rouvrirait pas le clavier.
    input.current?.focus();
    setStatus('saving');
    try {
      await createList(name);
      // Ce qui a été tapé pendant l'écriture reste.
      setName((current) => (current === name ? '' : current));
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
      <label htmlFor={inputId}>Nouvelle liste</label>
      <div className="flex gap-2">
        <TextField
          ref={input}
          id={inputId}
          className="flex-1"
          maxLength={listNameSchema.maxLength ?? undefined}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" disabled={!canCreate}>
          Créer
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
