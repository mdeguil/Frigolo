import { useEffect, useState } from 'react';
import { isDatabasePersistent } from '@/data/is-database-persistent';
import { recordOpening } from '../mutations';
import { getOpenCount } from '../queries';

interface LocalDatabaseCheck {
  openCount: number;
  persistent: boolean;
}

export type LocalDatabaseState =
  | { status: 'opening' }
  | ({ status: 'ready' } & LocalDatabaseCheck)
  | { status: 'error'; message: string };

/** Vérifie la base locale à l'ouverture de l'écran, par une vraie écriture puis une vraie lecture. */
export function useLocalDatabaseCheck(): LocalDatabaseState {
  const [state, setState] = useState<LocalDatabaseState>({ status: 'opening' });

  // En développement, StrictMode lance l'effet deux fois : le compteur avance alors de 2.
  useEffect(() => {
    let ignore = false;

    checkLocalDatabase().then(
      (check) => {
        if (!ignore) setState({ status: 'ready', ...check });
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (!ignore) setState({ status: 'error', message });
      },
    );

    return () => {
      ignore = true;
    };
  }, []);

  return state;
}

async function checkLocalDatabase(): Promise<LocalDatabaseCheck> {
  await recordOpening();
  const openCount = await getOpenCount();

  return { openCount, persistent: isDatabasePersistent() };
}
