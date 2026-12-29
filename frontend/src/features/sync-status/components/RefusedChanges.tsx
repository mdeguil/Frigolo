import { useRefusedChanges } from '../hooks/useRefusedChanges';
import { RefusedChangeItem } from './RefusedChangeItem';

interface RefusedChangesProps {
  /** Le dernier message est parti avec le focus. */
  onEmptied: () => void;
}

/** Les modifications que le serveur n'a pas gardées, une par message. */
export function RefusedChanges({ onEmptied }: RefusedChangesProps) {
  const changes = useRefusedChanges();

  if (changes.length === 0) return null;

  return (
    <ul className="mx-auto flex w-full max-w-md flex-col gap-3 px-6 pt-4">
      {changes.map((change) => (
        <RefusedChangeItem key={change.id} change={change} onEmptied={onEmptied} />
      ))}
    </ul>
  );
}
