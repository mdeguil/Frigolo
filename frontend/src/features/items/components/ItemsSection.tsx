import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { checkboxId } from '../checkbox-id';
import { useChecks } from '../hooks/useChecks';
import { useItems } from '../hooks/useItems';
import { useNeighbourFocus } from '../hooks/useNeighbourFocus';
import { usePlacement } from '../hooks/usePlacement';
import { useWholeTap } from '../hooks/useWholeTap';
import type { Item } from '../queries';
import { ItemRow } from './ItemRow';
import { NewItemForm } from './NewItemForm';

interface ItemsSectionProps {
  /** Ne change pas : l'écran d'une autre liste est remonté (`key`). */
  listId: string;
  /** La ligne qui avait le focus est partie, sans voisine pour le prendre. */
  onFocusLost: () => void;
}

const NO_ITEMS: Item[] = [];
const itemsStyle = 'flex flex-col divide-y divide-ink-muted/20 rounded-card bg-surface shadow';

/** Les articles de la liste ouverte, et la barre d'ajout collée en bas de l'écran. */
export function ItemsSection({ listId, onFocusLost }: ItemsSectionProps) {
  const state = useItems(listId);
  const isReady = state.status === 'ready';
  const { items, check, hasFailed } = useChecks(isReady ? state.data : NO_ITEMS);
  const { toTake, inCart } = usePlacement(items);
  const handleRowRemoved = useNeighbourFocus([toTake, inCart], onFocusLost);
  const rows = useRef<HTMLDivElement>(null);
  useWholeTap(rows);
  const cartTitleId = useId();

  /** Les articles déjà montrés : passé dans le panier, une ligne n'est pas nouvelle. */
  const knownIds = useRef<Set<string>>(undefined);
  useEffect(() => {
    if (isReady) knownIds.current = new Set(items.map(({ id }) => id));
  });

  const [addedId, setAddedId] = useState<string>();
  const isAddedShown = items.some(({ id }) => id === addedId);
  useEffect(() => {
    if (addedId === undefined || !isAddedShown) return;
    const row = document.getElementById(checkboxId(addedId))?.closest('li');
    row?.scrollIntoView({ block: 'nearest' });
  }, [addedId, isAddedShown]);

  if (state.status === 'loading') {
    return (
      <p role="status" className="text-ink-muted">
        Ouverture de tes articles…
      </p>
    );
  }

  const renderRow = (item: Item) => (
    <ItemRow
      key={item.id}
      item={item}
      isNew={knownIds.current !== undefined && !knownIds.current.has(item.id)}
      onCheck={(isChecked) => check(item.id, isChecked)}
      onRemoved={() => handleRowRemoved(item.id)}
    />
  );

  return (
    <>
      {(state.status === 'error' || state.isOutdated) && (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-danger">
            Tes articles ne s'ouvrent pas sur cet appareil.
          </p>
          <Button onClick={() => window.location.reload()}>Recharger</Button>
        </div>
      )}
      {isReady && (
        <>
          <div ref={rows} className="flex flex-col gap-6">
            {items.length === 0 && <p className="text-ink-muted">Aucun article pour l'instant.</p>}
            {toTake.length > 0 && (
              <ul aria-label="À prendre" className={itemsStyle}>
                {toTake.map(renderRow)}
              </ul>
            )}
            {inCart.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 id={cartTitleId} className="font-display text-2xl text-primary">
                  Dans le panier ({inCart.length})
                </h2>
                <ul aria-labelledby={cartTitleId} className={itemsStyle}>
                  {inCart.map(renderRow)}
                </ul>
              </section>
            )}
          </div>
          {/* Elle va jusqu'au bord de l'écran, sous lequel les lignes passent. */}
          <div className="sticky bottom-0 -mx-1 mt-auto -mb-page-bottom flex flex-col gap-2 border-ink-muted/20 border-t bg-background px-1 pt-3 pb-page-bottom">
            {hasFailed && (
              <p role="alert" className="text-danger">
                Le changement n'a pas été enregistré.
              </p>
            )}
            <NewItemForm listId={listId} onAdded={setAddedId} />
          </div>
        </>
      )}
    </>
  );
}
