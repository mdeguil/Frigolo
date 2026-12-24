import { useLocalDatabaseCheck } from '../hooks/useLocalDatabaseCheck';
import { DatabaseStatus } from './DatabaseStatus';

/** Page provisoire : elle montre l'état réel de la base locale, avant les vrais écrans. */
export function HomePage() {
  const database = useLocalDatabaseCheck();

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="font-display text-6xl text-primary">Frigolo</h1>
      <DatabaseStatus database={database} />
    </main>
  );
}
