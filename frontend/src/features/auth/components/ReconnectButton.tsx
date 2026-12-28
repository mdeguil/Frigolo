import type { Ref } from 'react';
import { Button } from '@/ui/Button';
import { useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { NetworkError } from './NetworkError';

interface ReconnectButtonProps {
  returnTo: string;
  ref?: Ref<HTMLButtonElement>;
}

export function ReconnectButton({ returnTo, ref }: ReconnectButtonProps) {
  const { status, signIn } = useGoogleSignIn(returnTo);

  return (
    <>
      <Button ref={ref} disabled={status === 'pending'} onClick={signIn}>
        Se reconnecter
      </Button>
      {status === 'unreachable' && <NetworkError />}
    </>
  );
}
