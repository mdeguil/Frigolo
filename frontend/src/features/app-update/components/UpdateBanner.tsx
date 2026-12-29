import { useRegisterSW } from 'virtual:pwa-register/react';
import { useEffect } from 'react';
import { Button } from '@/ui/Button';
import { setUpdateOffered } from '../hooks/useIsUpdateOffered';

/** Enregistre le service worker et propose de recharger quand une version est prête. */
export function UpdateBanner() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    setUpdateOffered(needRefresh);
    return () => setUpdateOffered(false);
  }, [needRefresh]);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-4 bg-surface px-4 py-2 shadow"
    >
      <p>Nouvelle version disponible</p>
      <Button onClick={() => updateServiceWorker()}>Recharger</Button>
    </div>
  );
}
