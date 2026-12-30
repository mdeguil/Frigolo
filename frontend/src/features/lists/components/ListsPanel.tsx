import { useEffect, useRef } from 'react';
import { Button } from '@/ui/Button';
import { useLists } from '../hooks/useLists';
import { ListRow } from './ListRow';
import { NewListForm } from './NewListForm';

interface ListsPanelProps {
  /** À côté d'une liste ouverte : son titre cède le premier rang. */
  isBeside: boolean;
}

export function ListsPanel({ isBeside }: ListsPanelProps) {
  const state = useLists();
  const title = useRef<HTMLHeadingElement>(null);
  /** Les listes présentes à l'ouverture de l'écran. */
  const firstIds = useRef<Set<string>>(undefined);
  if (state.status === 'ready') firstIds.current ??= new Set(state.data.lists.map(({ id }) => id));
  const hasFailed = state.status === 'error' || (state.status === 'ready' && state.isOutdated);

  // La liste ouverte vient de se fermer, supprimée ou quittée : le focus perdu revient ici.
  const wasBeside = useRef(isBeside);
  useEffect(() => {
    if (wasBeside.current && !isBeside && document.activeElement === document.body) {
      title.current?.focus();
    }
    wasBeside.current = isBeside;
  }, [isBeside]);
  const Title = isBeside ? 'h2' : 'h1';

  return (
    <div className="flex flex-col gap-6">
      {/* Reçoit le focus quand la ligne qui l'avait n'existe plus. */}
      <Title ref={title} tabIndex={-1} className="font-display text-4xl text-primary">
        Mes listes
      </Title>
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
          {state.data.lists.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {state.data.lists.map((list) => (
                <ListRow
                  key={list.id}
                  list={list}
                  isNew={!firstIds.current?.has(list.id)}
                  onRemoved={() => title.current?.focus()}
                />
              ))}
            </ul>
          ) : state.data.received ? (
            <p className="text-ink-muted">Tu n'as pas encore de liste.</p>
          ) : (
            <p role="status" className="text-ink-muted">
              Récupération de tes listes…
            </p>
          )}
          <NewListForm />
        </>
      )}
    </div>
  );
}
