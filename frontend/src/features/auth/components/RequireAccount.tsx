import { Navigate, Outlet } from 'react-router';
import { useAccount } from '../hooks/useAccount';
import { AccountSwitchPage } from './AccountSwitchPage';

/** Réserve les écrans à un compte connu de l'appareil, avec ou sans réseau. */
export function RequireAccount() {
  const state = useAccount();

  if (state.status === 'checking') {
    return (
      <p role="status" className="flex min-h-dvh items-center justify-center p-6 text-ink-muted">
        Ouverture de Frigolo…
      </p>
    );
  }

  if (state.status === 'signed-out') return <Navigate to="/login" replace />;

  if (state.status === 'switching') {
    const { account, next, pendingCount } = state;
    return <AccountSwitchPage account={account} next={next} pendingCount={pendingCount} />;
  }

  // Le même arbre quel que soit l'état de la session : l'écran n'est remonté que pour une autre base,
  // celle d'un autre compte ou celle du même compte rouverte, sans rien garder de la première.
  return <Outlet key={`${state.account.id} ${state.databaseKey}`} />;
}
