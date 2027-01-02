import { useEffect, useRef, useState } from 'react';
import { signOut } from '@/data/account';
import { settlePendingChanges } from '@/data/sync';
import { Button } from '@/ui/Button';
import { NetworkError } from './NetworkError';

interface SignOutProps {
  /** Le compte affiché. */
  accountId: string;
}

/** Un double appui ne doit pas effacer un message que personne n'a pu lire. */
const IGNORED_DELAY = 500;

/** Se déconnecter efface la base de l'appareil : ce qui n'a pas pu partir se perd, avec accord seulement. */
export function SignOut({ accountId }: SignOutProps) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'pending' | 'unreachable' | 'refused'>(
    'idle',
  );
  // Ce qu'il faut accepter de perdre, `null` si le nombre est inconnu. `undefined` : rien à demander.
  const [pendingCount, setPendingCount] = useState<number | null>();
  const isPending = status === 'sending' || status === 'pending';
  const isAsking = pendingCount !== undefined;
  const isRefused = status === 'refused';
  const signOutButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  // `performance.now()` ne recule jamais, contrairement à l'horloge de l'appareil.
  const refusedAt = useRef(Number.NEGATIVE_INFINITY);

  // Le bouton qui avait le focus disparaît ou se désactive : le focus suit, sur le choix sans risque.
  useEffect(() => {
    if (isPending) return;
    if (isAsking) cancelButton.current?.focus();
    else if (wasAsking.current || isRefused) signOutButton.current?.focus();
    wasAsking.current = isAsking;
  }, [isAsking, isPending, isRefused]);

  async function handleSignOut() {
    if (performance.now() - refusedAt.current < IGNORED_DELAY) return;
    setStatus('pending');
    const remaining = await settlePendingChanges(() => setStatus('sending'));
    if (remaining === 0) await leave(0);
    else if (remaining === 'refused') stopOnRefusal();
    else ask(remaining);
  }

  /** Le message du refus partirait avec la base : la personne le lit d'abord. */
  function stopOnRefusal() {
    refusedAt.current = performance.now();
    setStatus('refused');
  }

  function ask(count: number | null) {
    setPendingCount(count);
    setStatus('idle');
  }

  function handleCancel() {
    setPendingCount(undefined);
    setStatus('idle');
  }

  async function leave(acceptedLoss: number | null) {
    setStatus('pending');
    const result = await signOut(accountId, acceptedLoss);
    // Une fois déconnecté, RequireAccount quitte la page.
    if (result === 'signed-out') return;
    if (result === 'unreachable') setStatus('unreachable');
    // Des modifications se sont ajoutées pendant la demande.
    else ask(result.pendingCount);
  }

  if (!isAsking) {
    return (
      <div className="flex flex-col gap-2">
        <Button
          ref={signOutButton}
          variant="secondary"
          disabled={isPending}
          onClick={handleSignOut}
        >
          Se déconnecter
        </Button>
        {status === 'sending' && <p role="status">Envoi de tes modifications…</p>}
        {status === 'unreachable' && <NetworkError />}
        {isRefused && (
          <p role="alert" className="text-danger">
            Une modification n'a pas pu être enregistrée. Lis le message en haut de l'écran, puis
            déconnecte-toi.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow">
      <p role="alert">{describeLoss(pendingCount)}</p>
      <Button variant="danger" disabled={isPending} onClick={() => leave(pendingCount)}>
        Se déconnecter quand même
      </Button>
      <Button ref={cancelButton} variant="secondary" disabled={isPending} onClick={handleCancel}>
        Annuler
      </Button>
      {status === 'unreachable' && <NetworkError />}
    </div>
  );
}

function describeLoss(count: number | null): string {
  if (count === null) {
    return "Des modifications n'ont peut-être pas été envoyées. Elles seraient perdues.";
  }
  if (count === 1) return "1 modification n'a pas été envoyée. Elle sera perdue.";
  return `${count} modifications n'ont pas été envoyées. Elles seront perdues.`;
}
