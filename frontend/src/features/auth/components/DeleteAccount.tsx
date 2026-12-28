import { useEffect, useRef, useState } from 'react';
import { deleteAccount } from '@/data/account';
import { Button } from '@/ui/Button';
import { NetworkError } from './NetworkError';
import { ReconnectButton } from './ReconnectButton';

type Step = 'idle' | 'confirming' | 'deleting' | 'unreachable' | 'recent-sign-in-required';

/** La suppression du compte, confirmée dans la page. */
export function DeleteAccount() {
  const [step, setStep] = useState<Step>('idle');
  const openButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const reconnectButton = useRef<HTMLButtonElement>(null);
  const wasOpened = useRef(false);

  // Le bouton qui avait le focus disparaît ou se désactive : le focus suit, sur le choix sans risque.
  useEffect(() => {
    if (step === 'confirming' || step === 'unreachable') cancelButton.current?.focus();
    if (step === 'recent-sign-in-required') reconnectButton.current?.focus();
    if (step === 'idle' && wasOpened.current) openButton.current?.focus();
    if (step !== 'idle') wasOpened.current = true;
  }, [step]);

  async function handleConfirm() {
    setStep('deleting');
    const result = await deleteAccount();
    // Une fois le compte supprimé, RequireAccount quitte la page.
    if (result !== 'deleted') setStep(result);
  }

  if (step === 'idle') {
    return (
      <Button ref={openButton} variant="danger" onClick={() => setStep('confirming')}>
        Supprimer mon compte
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow">
      {step === 'recent-sign-in-required' ? (
        <>
          <p role="alert">Par sécurité, reconnecte-toi avant de supprimer ton compte.</p>
          <ReconnectButton ref={reconnectButton} returnTo="/account" />
        </>
      ) : (
        <>
          <p>Ton compte et toutes tes listes seront effacés définitivement.</p>
          <Button variant="danger" disabled={step === 'deleting'} onClick={handleConfirm}>
            Supprimer définitivement
          </Button>
        </>
      )}
      <Button
        ref={cancelButton}
        variant="secondary"
        disabled={step === 'deleting'}
        onClick={() => setStep('idle')}
      >
        Annuler
      </Button>
      {step === 'unreachable' && <NetworkError />}
    </div>
  );
}
