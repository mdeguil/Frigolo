import { useEffect, useRef, useState } from 'react';
import { type DeletionResult, deleteAccount } from '@/data/account';
import { Button } from '@/ui/Button';
import { NetworkError } from './NetworkError';
import { ReconnectButton } from './ReconnectButton';

type Step = 'idle' | 'confirming' | 'deleting' | Exclude<DeletionResult, 'deleted'>;

interface DeleteAccountProps {
  /** Le compte affiché. */
  accountId: string;
}

/** La suppression du compte, confirmée dans la page. */
export function DeleteAccount({ accountId }: DeleteAccountProps) {
  const [step, setStep] = useState<Step>('idle');
  // Un autre onglet peut changer le compte affiché : la confirmation reste pour celui du départ.
  const confirmedId = useRef(accountId);
  const openButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const reconnectButton = useRef<HTMLButtonElement>(null);
  const wasOpened = useRef(false);

  // Le bouton qui avait le focus disparaît ou se désactive : le focus suit, sur le choix sans risque.
  useEffect(() => {
    if (step === 'confirming' || step === 'unreachable' || step === 'unconfirmed') {
      cancelButton.current?.focus();
    }
    if (step === 'recent-sign-in-required') reconnectButton.current?.focus();
    if ((step === 'idle' && wasOpened.current) || step === 'account-changed') {
      openButton.current?.focus();
    }
    if (step !== 'idle') wasOpened.current = true;
  }, [step]);

  function handleOpen() {
    confirmedId.current = accountId;
    setStep('confirming');
  }

  async function handleConfirm() {
    setStep('deleting');
    const result = await deleteAccount(confirmedId.current);
    // Une fois le compte supprimé, RequireAccount quitte la page, sauf si un autre s'est connecté.
    setStep(result === 'deleted' ? 'idle' : result);
  }

  if (step === 'idle' || step === 'account-changed') {
    return (
      <div className="flex flex-col gap-2">
        <Button ref={openButton} variant="danger" onClick={handleOpen}>
          Supprimer mon compte
        </Button>
        {step === 'account-changed' && (
          <p role="alert" className="text-danger">
            Le compte connecté a changé. Vérifie le nom affiché avant de recommencer.
          </p>
        )}
      </div>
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
          <p>
            Ton compte et toutes tes listes seront effacés définitivement, du serveur et de cet
            appareil. Un autre appareil où tu es connecté garde sa copie jusqu'à la prochaine
            connexion.
          </p>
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
      {step === 'unconfirmed' && (
        <p role="alert" className="text-danger">
          Impossible de savoir si ton compte a été effacé. Réessaie avec du réseau.
        </p>
      )}
    </div>
  );
}
