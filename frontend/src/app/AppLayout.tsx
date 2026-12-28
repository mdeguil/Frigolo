import { Link, Outlet } from 'react-router';
import { SessionExpiredBanner } from '@/features/auth';

const linkClass =
  'inline-flex min-h-touch items-center rounded-control px-3 text-primary underline focus-visible:outline-2 focus-visible:outline-primary';

/** L'en-tête commun aux écrans protégés. */
export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SessionExpiredBanner />
      <header className="flex justify-between px-3 py-2">
        {/* Installée, l'app n'a pas de bouton retour : il faut un chemin vers l'accueil. */}
        <Link to="/" className={linkClass}>
          Accueil
        </Link>
        <Link to="/account" className={linkClass}>
          Mon compte
        </Link>
      </header>
      <Outlet />
    </div>
  );
}
