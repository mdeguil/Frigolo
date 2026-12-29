import { useState } from 'react';
import { useLocation } from 'react-router';
import { type Account, confirmAccountSwitch } from '@/data/account';
import { ofName } from '@/lib/of-name';
import { Button } from '@/ui/Button';
import { useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { NetworkError } from './NetworkError';

interface AccountSwitchPageProps {
  account: Account;
  /** Le compte qui vient de se connecter. */
  next: Account;
  /** `null` : nombre inconnu. */
  pendingCount: number | null;
}

/** Demande quoi faire des modifications de l'ancien compte avant de passer au nouveau. */
export function AccountSwitchPage({ account, next, pendingCount }: AccountSwitchPageProps) {
  const { pathname } = useLocation();
  const { status, signIn } = useGoogleSignIn(pathname, account.email);
  const [abandon, setAbandon] = useState<'idle' | 'pending' | 'unreachable' | 'blocked'>('idle');
  const isPending = status === 'pending' || abandon === 'pending';

  async function handleAbandon() {
    setAbandon('pending');
    const result = await confirmAccountSwitch();
    // Une fois passé à l'autre compte, RequireAccount quitte la page. Si la file a grandi, elle reste.
    setAbandon(result === 'done' ? 'idle' : result);
  }

  return (
    <main className="wrap-anywhere mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="font-display text-4xl text-primary">Changer de compte</h1>
      <p role="alert">{describePending(pendingCount, ofName(account.name))}</p>
      <p className="text-ink-muted text-sm">
        Tu passes de {account.email} à {next.email}.
      </p>
      <Button disabled={isPending} onClick={signIn}>
        Revenir au compte {ofName(account.name)}
      </Button>
      {status === 'unreachable' && <NetworkError />}
      <Button variant="secondary" disabled={isPending} onClick={handleAbandon}>
        {pendingCount === 1 ? "L'abandonner" : 'Les abandonner'} et continuer avec {next.name}
      </Button>
      {abandon === 'unreachable' && <NetworkError />}
      {abandon === 'blocked' && (
        <p role="alert" className="text-danger">
          Rien n'a été effacé : les données de cet appareil ne répondent pas. Réessaie.
        </p>
      )}
    </main>
  );
}

function describePending(count: number | null, owner: string): string {
  if (count === null) return `Des modifications ${owner} n'ont peut-être pas été envoyées.`;
  if (count === 1) return `1 modification ${owner} n'a pas été envoyée.`;
  return `${count} modifications ${owner} n'ont pas été envoyées.`;
}
