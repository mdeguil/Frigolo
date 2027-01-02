import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { DangerButton } from '@/ui/DangerButton';
import type { ReportFailure } from '../hooks/useLastFailure';
import { deleteItems } from '../mutations';

interface EmptyCartConfirmationProps {
  /** Les articles à supprimer. */
  itemIds: string[];
  onCancel: () => void;
  report: ReportFailure;
}

const NOT_EMPTIED = "Le panier n'a pas été vidé.";

export function EmptyCartConfirmation({ itemIds, onCancel, report }: EmptyCartConfirmationProps) {
  const [isEmptying, setEmptying] = useState(false);
  const confirmation = useRef<HTMLFieldSetElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  // Le focus va sur le choix sans risque. Près de la barre d'ajout, la question se montre en entier.
  useEffect(() => {
    cancelButton.current?.focus({ preventScroll: true });
    confirmation.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  useEffect(() => () => report(NOT_EMPTIED, false), [report]);

  async function handleEmpty() {
    if (isEmptying) return;
    setEmptying(true);
    report(NOT_EMPTIED, false);
    try {
      // La question se ferme quand la base est relue : il n'y a alors plus d'article visé.
      await deleteItems(itemIds);
    } catch {
      setEmptying(false);
      report(NOT_EMPTIED, true);
      if (confirmation.current?.contains(document.activeElement)) {
        cancelButton.current?.focus({ preventScroll: true });
      }
    }
  }

  return (
    <fieldset
      ref={confirmation}
      aria-labelledby={questionId}
      className="flex min-w-0 flex-col gap-3 rounded-card bg-surface p-4 shadow"
    >
      <p id={questionId}>
        Supprimer {itemIds.length === 1 ? "l'article" : `les ${itemIds.length} articles`} du
        panier&nbsp;? C'est définitif.
      </p>
      {/* « Annuler » prend la place du bouton touché, à droite : seul l'autre côté supprime. */}
      <div className="flex justify-between gap-2">
        <DangerButton
          aria-describedby={questionId}
          aria-disabled={isEmptying}
          onPress={handleEmpty}
        >
          Vider
        </DangerButton>
        <Button
          ref={cancelButton}
          variant="secondary"
          aria-describedby={questionId}
          aria-disabled={isEmptying}
          onClick={() => {
            if (!isEmptying) onCancel();
          }}
        >
          Annuler
        </Button>
      </div>
    </fieldset>
  );
}
