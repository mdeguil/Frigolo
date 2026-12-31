import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from '@/ui/Button';
import { useFocusLeaving } from '@/ui/useFocusLeaving';
import type { CartQuestion } from '../hooks/useCartQuestion';
import type { ReportFailure } from '../hooks/useLastFailure';
import { EmptyCartConfirmation } from './EmptyCartConfirmation';
import { ItemList } from './ItemList';

interface CartSectionProps {
  /** Le nombre d'articles montrés dans le panier. */
  count: number;
  question: CartQuestion;
  report: ReportFailure;
  /** Le focus est parti avec le panier, ou avec la question. */
  onFocusLost: () => void;
  /** Les lignes. */
  children: ReactNode;
}

export function CartSection({ count, question, report, onFocusLost, children }: CartSectionProps) {
  const titleId = useId();
  const header = useRef<HTMLDivElement>(null);
  const emptyButton = useRef<HTMLButtonElement>(null);
  const isAsking = question.itemIds.length > 0;
  const wasAsking = useRef(isAsking);
  const isCancelled = useRef(false);

  useFocusLeaving(header, onFocusLost);

  // La question fermée, le focus qu'elle avait n'est nulle part.
  useEffect(() => {
    const hasClosed = wasAsking.current && !isAsking;
    wasAsking.current = isAsking;
    if (!hasClosed || document.activeElement !== document.body) return;
    if (isCancelled.current) emptyButton.current?.focus({ preventScroll: true });
    else onFocusLost();
  }, [isAsking, onFocusLost]);

  return (
    <section className="flex flex-col gap-2">
      <div ref={header} className="flex flex-col gap-2">
        {/* La hauteur du bouton est toujours prise : le titre ne bouge pas quand il s'en va. */}
        <div className="flex min-h-touch items-center gap-3">
          <h2 id={titleId} className="min-w-0 flex-1 font-display text-2xl text-primary">
            Dans le panier ({count})
          </h2>
          {!isAsking && (
            <Button
              ref={emptyButton}
              variant="secondary"
              className="shrink-0"
              aria-describedby={titleId}
              onClick={() => {
                isCancelled.current = false;
                question.ask();
              }}
            >
              Vider
            </Button>
          )}
        </div>
        {isAsking && (
          <EmptyCartConfirmation
            itemIds={question.itemIds}
            onCancel={() => {
              isCancelled.current = true;
              question.cancel();
            }}
            report={report}
          />
        )}
      </div>
      <ItemList aria-labelledby={titleId}>{children}</ItemList>
    </section>
  );
}
