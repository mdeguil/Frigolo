import { reloadApp, useIsUpdateOffered } from '@/features/app-update';
import { Button } from '@/ui/Button';
import { useSyncStatus } from '../hooks/useSyncStatus';

export function SyncStatus() {
  const { text, needsReload } = useSyncStatus();
  const isUpdateOffered = useIsUpdateOffered();

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 text-center">
      {/* Toujours dans la page, même vide : un lecteur d'écran en annonce les changements. */}
      <p role="status" className="min-h-5 text-ink-muted text-sm">
        {text}
      </p>
      {needsReload && !isUpdateOffered && (
        <Button variant="secondary" onClick={() => reloadApp()}>
          Recharger
        </Button>
      )}
    </div>
  );
}
