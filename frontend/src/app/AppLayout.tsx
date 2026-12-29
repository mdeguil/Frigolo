import { useRef } from 'react';
import { Outlet } from 'react-router';
import { SessionExpiredBanner } from '@/features/auth';
import { RefusedChanges, SyncStatus } from '@/features/sync-status';
import { TextLink } from '@/ui/TextLink';

/** L'en-tête commun aux écrans protégés. */
export function AppLayout() {
  const listsLink = useRef<HTMLAnchorElement>(null);

  return (
    <div className="flex min-h-dvh flex-col">
      <SessionExpiredBanner />
      <header className="py-2">
        <div className="flex justify-between px-3">
          {/* Installée, l'app n'a pas de bouton retour : il faut un chemin vers les listes. */}
          <TextLink ref={listsLink} to="/">
            Mes listes
          </TextLink>
          <TextLink to="/account">Mon compte</TextLink>
        </div>
        {/* Sur sa propre ligne : un texte long ne pousse ni ne coupe les liens. */}
        <SyncStatus />
      </header>
      <RefusedChanges onEmptied={() => listsLink.current?.focus()} />
      <Outlet />
    </div>
  );
}
