import { useRef } from 'react';
import { Button } from '@/ui/Button';
import { useLists } from '../hooks/useLists';
import { ListRow } from './ListRow';
import { NewListForm } from './NewListForm';

export function ListsPage() {
  const state = useLists();
  const title = useRef<HTMLHeadingElement>(null);
  /** Les listes présentes à l'ouverture de l'écran. */
  const firstIds = useRef<Set<string>>(undefined);
  if (state.status === 'ready') firstIds.current ??= new Set(state.lists.map(({ id }) => id));
  const hasFailed = state.status === 'error' || (state.status === 'ready' && state.isOutdated);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6">
      {/* Reçoit le focus quand la ligne qui l'avait n'existe plus. */}
      <h1 ref={title} tabIndex={-1} className="font-display text-4xl text-primary">
        Mes listes
      </h1>
      {state.status === 'loading' && (
        <p role="status" className="text-ink-muted">
          Ouverture de tes listes…
        </p>
      )}
      {hasFailed && (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-danger">
            Tes listes ne s'ouvrent pas sur cet appareil.
          </p>
          <Button onClick={() => window.location.reload()}>Recharger</Button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          {state.lists.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {state.lists.map((list) => (
                <ListRow
                  key={list.id}
                  list={list}
                  isNew={!firstIds.current?.has(list.id)}
                  onRemoved={() => title.current?.focus()}
                />
              ))}
            </ul>
          ) : state.received ? (
            <p className="text-ink-muted">Tu n'as pas encore de liste.</p>
          ) : (
            <p role="status" className="text-ink-muted">
              Récupération de tes listes…
            </p>
          )}
          <NewListForm />
        </>
      )}
    </main>
  );
}
