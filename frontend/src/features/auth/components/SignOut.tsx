import { useState } from 'react';
import { signOut } from '@/data/account';
import { Button } from '@/ui/Button';
import { NetworkError } from './NetworkError';

export function SignOut() {
  const [status, setStatus] = useState<'idle' | 'pending' | 'unreachable'>('idle');

  async function handleClick() {
    setStatus('pending');
    // Une fois déconnecté, RequireAccount quitte la page.
    if ((await signOut()) === 'unreachable') setStatus('unreachable');
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" disabled={status === 'pending'} onClick={handleClick}>
        Se déconnecter
      </Button>
      {status === 'unreachable' && <NetworkError />}
    </div>
  );
}
