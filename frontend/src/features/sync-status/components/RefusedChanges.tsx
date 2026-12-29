import { useRef } from 'react';
import { useRefusedChanges } from '../hooks/useRefusedChanges';
import { RefusedChangeItem } from './RefusedChangeItem';

interface RefusedChangesProps {
  /** Le dernier message est parti avec le focus. */
  onEmptied: () => void;
}

/** Après un départ, le message suivant remonte sous le doigt d'un double appui. */
const IGNORED_DELAY = 500;

/** Les modifications que le serveur n'a pas gardées, une par message. */
export function RefusedChanges({ onEmptied }: RefusedChangesProps) {
  const changes = useRefusedChanges();
  const leftAt = useRef(0);

  if (changes.length === 0) return null;

  return (
    <ul className="mx-auto flex w-full max-w-md flex-col gap-3 px-6 pt-4">
      {changes.map((change) => (
        <RefusedChangeItem
          key={change.id}
          change={change}
          canDismiss={() => Date.now() - leftAt.current >= IGNORED_DELAY}
          onLeft={() => {
            leftAt.current = Date.now();
          }}
          onEmptied={onEmptied}
        />
      ))}
    </ul>
  );
}
