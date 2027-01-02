import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ItemsSection } from '@/features/items';
import { ListHeader, type ListItem, useList } from '@/features/lists';
import { Button } from '@/ui/Button';
import { ListNotFound } from './ListNotFound';

export function ListContent({ listId }: { listId: string }) {
  const state = useList(listId);
  const navigate = useNavigate();
  const title = useRef<HTMLHeadingElement>(null);
  /** Pendant sa suppression ici, la liste reste à l'écran : « n'existe plus » ne passe pas. */
  const [deleting, setDeleting] = useState<ListItem | null>(null);
  /** La suppression peut finir après que la personne a ouvert un autre écran : elle y reste. */
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <p role="status" className="text-ink-muted">
        Ouverture de ta liste…
      </p>
    );
  }

  const list = state.status === 'ready' ? (state.data.list ?? deleting) : null;

  return (
    <>
      {(state.status === 'error' || state.isOutdated) && (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-danger">
            Ta liste ne s'ouvre pas sur cet appareil.
          </p>
          <Button onClick={() => window.location.reload()}>Recharger</Button>
        </div>
      )}
      {list && (
        <>
          <ListHeader
            list={list}
            titleRef={title}
            onDeleting={(isDeleting) => setDeleting(isDeleting ? list : null)}
            onDeleted={() => {
              if (isShown.current) navigate('/', { replace: true });
            }}
          />
          <ItemsSection
            listId={listId}
            onFocusLost={() => title.current?.focus({ preventScroll: true })}
          />
        </>
      )}
      {state.status === 'ready' &&
        !list &&
        (state.data.received ? (
          <ListNotFound />
        ) : (
          <p role="status" className="text-ink-muted">
            Récupération de ta liste…
          </p>
        ))}
    </>
  );
}
