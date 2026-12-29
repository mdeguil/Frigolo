import { Outlet } from 'react-router';
import { SessionExpiredBanner } from '@/features/auth';
import { TextLink } from '@/ui/TextLink';

/** L'en-tête commun aux écrans protégés. */
export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SessionExpiredBanner />
      <header className="flex justify-between px-3 py-2">
        {/* Installée, l'app n'a pas de bouton retour : il faut un chemin vers les listes. */}
        <TextLink to="/">Mes listes</TextLink>
        <TextLink to="/account">Mon compte</TextLink>
      </header>
      <Outlet />
    </div>
  );
}
