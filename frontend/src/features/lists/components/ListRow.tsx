import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import { useSettled } from '@/ui/useSettled';
import type { ListItem } from '../queries';
import { DeleteListConfirmation } from './DeleteListConfirmation';
import { RenameListForm } from './RenameListForm';

interface ListRowProps {
  list: ListItem;
  /** Arrivée après l'ouverture de l'écran. */
  isNew: boolean;
  /** La ligne supprimée ici, ou partie avec le focus. */
  onRemoved: () => void;
}

export function ListRow({ list, isNew, onRemoved }: ListRowProps) {
  // Envoyée aussitôt, une nouvelle liste ne grandit pas puis ne rétrécit pas sous le doigt.
  const showsPending = useSettled(list.pending, isNew ? false : list.pending);
  const [mode, setMode] = useState<'view' | 'renaming' | 'deleting'>('view');
  const row = useRef<HTMLLIElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const previousMode = useRef(mode);
  const nameId = useId();

  const removed = useRef(onRemoved);
  removed.current = onRemoved;

  // Supprimée ailleurs, la ligne peut emporter le focus. Lu avant qu'elle quitte la page.
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      if (element?.contains(document.activeElement)) removed.current();
    };
  }, []);

  // En quittant un mode, le focus revient au bouton qui l'avait ouvert.
  useEffect(() => {
    if (mode === 'view') {
      if (previousMode.current === 'renaming') renameButton.current?.focus();
      if (previousMode.current === 'deleting') deleteButton.current?.focus();
    }
    previousMode.current = mode;
  }, [mode]);

  return (
    <li ref={row} className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow">
      {mode === 'renaming' && <RenameListForm list={list} onClose={() => setMode('view')} />}
      {mode === 'deleting' && (
        <DeleteListConfirmation
          list={list}
          onCancel={() => setMode('view')}
          onDeleted={onRemoved}
        />
      )}
      {mode === 'view' && (
        <>
          <div className="wrap-anywhere">
            <p id={nameId}>{list.name}</p>
            {showsPending && <p className="text-ink-muted text-sm">Pas encore envoyée</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              ref={renameButton}
              variant="secondary"
              aria-describedby={nameId}
              onClick={() => setMode('renaming')}
            >
              Renommer
            </Button>
            <Button
              ref={deleteButton}
              variant="secondary"
              aria-describedby={nameId}
              onClick={() => setMode('deleting')}
            >
              Supprimer
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
