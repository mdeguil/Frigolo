import { useLocation } from 'react-router';
import { useAccount } from '../hooks/useAccount';
import { ReconnectButton } from './ReconnectButton';

/** Ne s'affiche que si la session a expiré : l'app reste utilisable en attendant. */
export function SessionExpiredBanner() {
  const account = useAccount();
  const { pathname } = useLocation();

  if (account.status !== 'signed-in' || account.session !== 'expired') return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-2 shadow">
      <p role="status">Reconnecte-toi pour synchroniser.</p>
      <ReconnectButton returnTo={pathname} />
    </div>
  );
}
