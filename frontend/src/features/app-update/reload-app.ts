/**
 * Recharge l'app, dans sa nouvelle version si elle attend ou s'installe : sinon, l'ancienne serait
 * resservie.
 */
export async function reloadApp(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const worker = registration?.waiting ?? registration?.installing;
  if (!worker) {
    location.reload();
    return;
  }
  const follow = () => {
    if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
    // `redundant` : l'installation a échoué, il n'y a plus rien à attendre.
    else if (worker.state === 'activated' || worker.state === 'redundant') location.reload();
  };
  worker.addEventListener('statechange', follow);
  follow();
}
