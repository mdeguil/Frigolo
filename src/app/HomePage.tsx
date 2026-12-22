import { useEffect, useState } from 'react';
import { checkLocalDatabase, type LocalDatabaseCheck } from '@/data/check-local-database';

type DatabaseState =
  | { status: 'opening' }
  | ({ status: 'ready' } & LocalDatabaseCheck)
  | { status: 'error'; message: string };

/** Page provisoire : elle montre l'état réel de la base locale, avant les vrais écrans. */
export function HomePage() {
  const [database, setDatabase] = useState<DatabaseState>({ status: 'opening' });

  // En développement, StrictMode lance l'effet deux fois : le compteur avance alors de 2.
  useEffect(() => {
    let ignore = false;

    checkLocalDatabase().then(
      (check) => {
        if (!ignore) setDatabase({ status: 'ready', ...check });
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (!ignore) setDatabase({ status: 'error', message });
      },
    );

    return () => {
      ignore = true;
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="font-display text-6xl text-primary">Frigolo</h1>
      <DatabaseStatus database={database} />
    </main>
  );
}

function DatabaseStatus({ database }: { database: DatabaseState }) {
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
