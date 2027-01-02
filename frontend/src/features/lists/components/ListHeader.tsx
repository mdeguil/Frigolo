import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useFocusOnOpen } from '@/ui/useFocusOnOpen';
import { useSettled } from '@/ui/useSettled';
import type { ListItem } from '../queries';
import { DeleteListConfirmation } from './DeleteListConfirmation';
import { ListMenu } from './ListMenu';
import { RenameListForm } from './RenameListForm';

interface ListHeaderProps {
  list: ListItem;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onDeleted: () => void;
  onDeleting: (isDeleting: boolean) => void;
}

/** Le titre de la liste ouverte, avec son menu. */
export function ListHeader({ list, titleRef, onDeleted, onDeleting }: ListHeaderProps) {
  const showsPending = useSettled(list.pending);
  const [mode, setMode] = useState<'view' | 'renaming' | 'deleting'>('view');
  const menuButton = useRef<HTMLButtonElement>(null);
  const previousMode = useRef(mode);
  const titleId = useId();

  useFocusOnOpen(titleRef);

  // En quittant un mode, le focus revient au bouton du menu qui l'avait ouvert.
  useEffect(() => {
    if (mode === 'view' && previousMode.current !== 'view') menuButton.current?.focus();
    previousMode.current = mode;
  }, [mode]);

  return (
    <header className="flex flex-col gap-6">
      <div className="flex items-start gap-3">
        <div className="relative min-w-0 flex-1 wrap-anywhere">
          <h1
            ref={titleRef}
            id={titleId}
            tabIndex={-1}
            className="flex min-h-touch items-center font-display text-3xl text-primary leading-tight"
          >
            {list.name}
          </h1>
          {/* Dans l'écart sous le titre (`gap-6`, 24 px pour une ligne de 20) : ni son arrivée ni son départ ne
              déplacent les articles sous le doigt. */}
          {showsPending && (
            <p className="absolute top-full text-ink-muted text-sm">Pas encore envoyée</p>
          )}
        </div>
        {mode === 'view' && (
          <ListMenu
            buttonRef={menuButton}
            describedBy={titleId}
            onRename={() => setMode('renaming')}
            onDelete={() => setMode('deleting')}
          />
        )}
      </div>
      {mode !== 'view' && (
        <div className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow">
          {mode === 'renaming' ? (
            <RenameListForm list={list} onClose={() => setMode('view')} />
          ) : (
            <DeleteListConfirmation
              list={list}
              onCancel={() => setMode('view')}
              onDeleted={onDeleted}
              onDeleting={onDeleting}
            />
          )}
        </div>
      )}
    </header>
  );
}
