import { useEffect, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { deleteList } from '../mutations';
import type { ListItem } from '../queries';

interface DeleteListConfirmationProps {
  list: ListItem;
  onCancel: () => void;
  onDeleted: () => void;
}

export function DeleteListConfirmation({ list, onCancel, onDeleted }: DeleteListConfirmationProps) {
  const [status, setStatus] = useState<'idle' | 'deleting' | 'failed'>('idle');
  const cancelButton = useRef<HTMLButtonElement>(null);
  const isDeleting = status === 'deleting';

  // Au départ et après un échec : le focus va sur le choix sans risque.
  useEffect(() => {
    if (status !== 'deleting') cancelButton.current?.focus();
  }, [status]);

  async function handleDelete() {
    setStatus('deleting');
    try {
      await deleteList(list.id);
      onDeleted();
    } catch {
      setStatus('failed');
    }
  }

  return (
    <>
      <p className="wrap-anywhere">Supprimer «&nbsp;{list.name}&nbsp;»&nbsp;? C'est définitif.</p>
      <div className="flex justify-end gap-2">
        <Button ref={cancelButton} variant="secondary" disabled={isDeleting} onClick={onCancel}>
          Annuler
        </Button>
        <Button variant="danger" disabled={isDeleting} onClick={handleDelete}>
          Supprimer
        </Button>
      </div>
      {status === 'failed' && (
        <p role="alert" className="text-danger">
          La liste n'a pas été supprimée.
        </p>
      )}
    </>
  );
}
