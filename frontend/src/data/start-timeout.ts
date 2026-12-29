/** Un seul délai pour plusieurs étapes. `signal` arrête celles qui savent s'arrêter. */
export function startTimeout(delay: number) {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), delay);
  const expired = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  // Le délai peut passer quand personne n'écoute encore cette promesse.
  expired.catch(() => {});
  return {
    signal,
    withinTimeout: <T>(work: Promise<T>) => Promise.race([work, expired]),
    stop: () => clearTimeout(timer),
  };
}
