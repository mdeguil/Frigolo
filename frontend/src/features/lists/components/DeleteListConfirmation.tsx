import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { deleteList } from '../mutations';
import type { ListItem } from '../queries';

interface DeleteListConfirmationProps {
  list: ListItem;
  onCancel: () => void;
  onDeleted: () => void;
  /** Vrai dès l'appui : la base change avant que `onDeleted` soit appelée. Faux après un échec. */
  onDeleting: (isDeleting: boolean) => void;
}

export function DeleteListConfirmation({
  list,
  onCancel,
  onDeleted,
  onDeleting,
}: DeleteListConfirmationProps) {
  const [status, setStatus] = useState<'idle' | 'deleting' | 'failed'>('idle');
  const cancelButton = useRef<HTMLButtonElement>(null);
  const questionId = useId();
  const isDeleting = status === 'deleting';

  // Au départ et après un échec : le focus va sur le choix sans risque.
  useEffect(() => {
    if (status !== 'deleting') cancelButton.current?.focus();
  }, [status]);

  async function handleDelete() {
    setStatus('deleting');
    onDeleting(true);
    try {
      await deleteList(list.id);
      onDeleted();
    } catch {
      onDeleting(false);
      setStatus('failed');
    }
  }

  return (
    <>
      <p id={questionId} className="wrap-anywhere">
        Supprimer «&nbsp;{list.name}&nbsp;»&nbsp;? C'est définitif.
      </p>
      {/* Un double appui sur « Supprimer » ne doit rien effacer : « Annuler » prend sa place, à
          droite, et la suppression part à gauche. */}
      <div className="flex justify-between gap-2">
        <Button
          variant="danger"
          aria-describedby={questionId}
          disabled={isDeleting}
          onClick={handleDelete}
        >
          Supprimer
        </Button>
        <Button
          ref={cancelButton}
          variant="secondary"
          aria-describedby={questionId}
          disabled={isDeleting}
          onClick={onCancel}
        >
          Annuler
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
