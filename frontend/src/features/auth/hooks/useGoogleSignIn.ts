import { useEffect, useState } from 'react';
import { signInWithGoogle } from '@/data/account';

/** Lance la connexion avec Google, puis revient sur `returnTo`. `email` : le compte à proposer. */
export function useGoogleSignIn(returnTo: string, email?: string) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'unreachable'>('idle');

  // « Retour » depuis Google peut réafficher la page telle quelle : le bouton doit resservir.
  useEffect(() => {
    function reset(event: PageTransitionEvent) {
      if (event.persisted) setStatus('idle');
    }
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  async function signIn() {
    setStatus('pending');
    // Si la redirection part, la page est quittée : le bouton reste désactivé.
    if ((await signInWithGoogle(returnTo, email)) === 'unreachable') setStatus('unreachable');
  }

  return { status, signIn };
}
