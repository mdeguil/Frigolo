import { Navigate, Outlet } from 'react-router';
import { useAccount } from '../hooks/useAccount';

/** Réserve les écrans à un compte connu de l'appareil, avec ou sans réseau. */
export function RequireAccount() {
  const { status } = useAccount();

  if (status === 'checking') {
    return (
      <p role="status" className="flex min-h-dvh items-center justify-center p-6 text-ink-muted">
        Ouverture de Frigolo…
      </p>
    );
  }

  if (status === 'signed-out') return <Navigate to="/login" replace />;

  // Le même arbre quel que soit l'état de la session : l'écran n'est pas remonté.
  return <Outlet />;
}
