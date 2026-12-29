import { Navigate, useSearchParams } from 'react-router';
import { Button } from '@/ui/Button';
import { TextLink } from '@/ui/TextLink';
import { useAccount } from '../hooks/useAccount';
import { useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { NetworkError } from './NetworkError';

export function LoginPage() {
  const account = useAccount();
  const { status, signIn } = useGoogleSignIn('/');
  const [searchParams] = useSearchParams();
  const error = searchParams.get('error');

  // `switching` : l'accueil demande quoi faire des modifications en attente.
  const isConnected =
    account.status === 'switching' ||
    (account.status === 'signed-in' && account.session === 'active');

  // Après une connexion annulée, on reste ici pour l'expliquer.
  if (isConnected && error === null) {
    return <Navigate to="/" replace />;
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="font-display text-6xl text-primary">Frigolo</h1>
      <Button className="w-full" disabled={status === 'pending'} onClick={signIn}>
        Continuer avec Google
      </Button>
      {status === 'unreachable' && <NetworkError />}
      {status === 'idle' && error !== null && (
        <p role="alert" className="text-danger">
          {error === 'access_denied'
            ? 'Connexion annulée.'
            : "La connexion avec Google n'a pas abouti. Réessaie."}
        </p>
      )}
      {(isConnected || account.status === 'signed-in') && (
        <TextLink to="/">Retour à l'accueil</TextLink>
      )}
    </main>
  );
}
