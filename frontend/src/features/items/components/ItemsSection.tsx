import { useEffect, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { checkboxId } from '../checkbox-id';
import { useCartQuestion } from '../hooks/useCartQuestion';
import { useChecks } from '../hooks/useChecks';
import { useEditing } from '../hooks/useEditing';
import { useItems } from '../hooks/useItems';
import { useLastFailure } from '../hooks/useLastFailure';
import { useNeighbourFocus } from '../hooks/useNeighbourFocus';
import { usePlacement } from '../hooks/usePlacement';
import { useWholeTap } from '../hooks/useWholeTap';
import type { Item } from '../queries';
import { CartSection } from './CartSection';
import { EditItemForm } from './EditItemForm';
import { ItemList } from './ItemList';
import { ItemRow } from './ItemRow';
import { NewItemForm } from './NewItemForm';

interface ItemsSectionProps {
  /** Ne change pas : l'écran d'une autre liste est remonté (`key`). */
  listId: string;
  /** La ligne qui avait le focus est partie, sans voisine pour le prendre. */
  onFocusLost: () => void;
}

const NO_ITEMS: Item[] = [];

const idsOf = (items: Item[]) => items.map(({ id }) => id);

/** Les articles de la liste ouverte, et la barre d'ajout collée en bas de l'écran. */
export function ItemsSection({ listId, onFocusLost }: ItemsSectionProps) {
  const state = useItems(listId);
  const isReady = state.status === 'ready';
  const { message, report } = useLastFailure();
  const { items, check } = useChecks(isReady ? state.data : NO_ITEMS, (hasFailed) =>
    report("Le changement n'a pas été enregistré.", hasFailed),
  );
  const editing = useEditing(items);
  const { toTake, inCart } = usePlacement(items, editing.request?.itemId);
  const cartQuestion = useCartQuestion(inCart);
  const giveFocusToNeighbour = useNeighbourFocus([toTake, inCart], onFocusLost);
  const wholeTap = useWholeTap(
    [editing.request, cartQuestion.itemIds.length > 0],
    [...idsOf(toTake), ...(inCart.length > 0 ? ['cart-title', ...idsOf(inCart)] : [])],
  );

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

  /** Pendant une saisie, la touche suivante cocherait la ligne voisine : le focus va au titre. */
  function handleRowRemoved(itemId: string) {
    if (editing.isDeletedElsewhere(itemId)) onFocusLost();
    else giveFocusToNeighbour(itemId);
  }

  const renderRow = (item: Item) => (
    <ItemRow
      key={item.id}
      item={item}
      isNew={knownIds.current !== undefined && !knownIds.current.has(item.id)}
      form={
        editing.request?.itemId === item.id && (
          <EditItemForm
            item={item}
            request={editing.request}
            onClose={() => editing.close(item.id)}
            onDraftChange={editing.reportDraft}
            report={report}
          />
        )
      }
      onCheck={(isChecked) => check(item.id, isChecked)}
      onEdit={() => editing.open(item.id)}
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
          {/* `pb-9` : avec l'écart de la colonne, 60 px. Tout en bas de la page, un message d'échec sur deux
              lignes (57 px) ne cache pas la dernière.
              `**:scroll-m…` : ce qui se montre ou prend le focus ne reste ni sous la barre d'ajout, ni coupé en
              haut de l'écran.
              `touch-manipulation` : deux appuis rapides ne zooment pas. */}
          <div
            {...wholeTap}
            className="flex touch-manipulation flex-col gap-6 pb-9 **:scroll-mt-touch **:scroll-mb-add-bar"
          >
            {items.length === 0 && <p className="text-ink-muted">Aucun article pour l'instant.</p>}
            {toTake.length > 0 && (
              <ItemList aria-label="À prendre">{toTake.map(renderRow)}</ItemList>
            )}
            {inCart.length > 0 && (
              <CartSection
                count={inCart.length}
                question={cartQuestion}
                report={report}
                onFocusLost={onFocusLost}
              >
                {inCart.map(renderRow)}
              </CartSection>
            )}
          </div>
          {/* Elle va jusqu'au bord de l'écran, sous lequel les lignes passent. */}
          <div className="sticky bottom-0 -mx-1 mt-auto -mb-page-bottom border-ink-muted/20 border-t bg-background px-1 pt-3 pb-page-bottom">
            {/* Par-dessus les lignes : ni son arrivée ni son départ ne les déplace sous le doigt. */}
            {message && (
              <p
                role="alert"
                className="absolute inset-x-0 bottom-full border-ink-muted/20 border-t bg-background px-1 pt-2 text-danger"
              >
                {message}
              </p>
            )}
            <NewItemForm
              listId={listId}
              onAdded={setAddedId}
              onFailedChange={(hasFailed) => report("L'article n'a pas été enregistré.", hasFailed)}
            />
          </div>
        </>
      )}
    </>
  );
}
