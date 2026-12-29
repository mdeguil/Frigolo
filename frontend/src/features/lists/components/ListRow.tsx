import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';
import type { ListItem } from '../queries';
import { DeleteListConfirmation } from './DeleteListConfirmation';
import { RenameListForm } from './RenameListForm';

interface ListRowProps {
  list: ListItem;
  onDeleted: () => void;
}

export function ListRow({ list, onDeleted }: ListRowProps) {
  const [mode, setMode] = useState<'view' | 'renaming' | 'deleting'>('view');
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const previousMode = useRef(mode);
  const nameId = useId();

  // En quittant un mode, le focus revient au bouton qui l'avait ouvert.
  useEffect(() => {
    if (mode === 'view') {
      if (previousMode.current === 'renaming') renameButton.current?.focus();
      if (previousMode.current === 'deleting') deleteButton.current?.focus();
    }
    previousMode.current = mode;
  }, [mode]);

  return (
    <li className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow">
      {mode === 'renaming' && <RenameListForm list={list} onClose={() => setMode('view')} />}
      {mode === 'deleting' && (
        <DeleteListConfirmation
          list={list}
          onCancel={() => setMode('view')}
          onDeleted={onDeleted}
        />
      )}
      {mode === 'view' && (
        <>
          <div className="wrap-anywhere">
            <p id={nameId}>{list.name}</p>
            {list.pending && <p className="text-ink-muted text-sm">Pas encore envoyée</p>}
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
