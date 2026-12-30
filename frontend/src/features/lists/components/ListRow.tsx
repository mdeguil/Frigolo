import { useLayoutEffect, useRef } from 'react';
import { NavLink } from 'react-router';
import { useSettled } from '@/ui/useSettled';
import type { ListItem } from '../queries';

interface ListRowProps {
  list: ListItem;
  /** Arrivée après l'ouverture de l'écran. */
  isNew: boolean;
  /** La ligne partie avec le focus. */
  onRemoved: () => void;
}

export function ListRow({ list, isNew, onRemoved }: ListRowProps) {
  // Envoyée aussitôt, une nouvelle liste ne grandit pas puis ne rétrécit pas sous le doigt.
  const showsPending = useSettled(list.pending, isNew ? false : list.pending);
  const row = useRef<HTMLLIElement>(null);

  const removed = useRef(onRemoved);
  removed.current = onRemoved;

  // Supprimée ailleurs, la ligne peut emporter le focus. Lu avant qu'elle quitte la page.
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      if (element?.contains(document.activeElement)) removed.current();
    };
  }, []);

  return (
    <li ref={row}>
      {/* La liste ouverte est marquée par `aria-current="page"`, et par la barre à gauche. */}
      <NavLink
        to={`/lists/${list.id}`}
        className="flex min-h-touch flex-col justify-center rounded-card border-surface border-l-4 bg-surface p-4 shadow wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-[current=page]:border-primary"
      >
        <span>{list.name}</span>
        {showsPending && <span className="text-ink-muted text-sm">Pas encore envoyée</span>}
      </NavLink>
    </li>
  );
}
