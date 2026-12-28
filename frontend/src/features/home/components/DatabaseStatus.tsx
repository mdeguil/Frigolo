import type { LocalDatabaseState } from '../hooks/useLocalDatabaseCheck';

interface DatabaseStatusProps {
  database: LocalDatabaseState;
}

export function DatabaseStatus({ database }: DatabaseStatusProps) {
  if (database.status === 'opening') {
    return <p role="status">Ouverture de la base locale…</p>;
  }

  if (database.status === 'error') {
    return (
      <div role="alert" className="text-danger">
        <p>La base locale ne s'ouvre pas</p>
        <p className="font-mono text-sm">{database.message}</p>
      </div>
    );
  }

  return (
    <div role="status">
      <p>Base locale prête</p>
      <p className="text-ink-muted text-sm">
        Ouvertures sur cet appareil : <span className="font-mono">{database.openCount}</span>
      </p>
      {!database.persistent && (
        <p className="text-danger text-sm">
          Ce navigateur ne garde pas les données : elles seront perdues à la fermeture.
        </p>
      )}
    </div>
  );
}
