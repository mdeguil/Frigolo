import { useCallback, useState } from 'react';

/** `hasFailed` : `false` à chaque essai et quand la personne renonce, `true` s'il échoue. */
export type ReportFailure = (message: string, hasFailed: boolean) => void;

/**
 * Un seul message d'échec à la fois : le plus récent. Celui d'une autre action revient quand il part, tant
 * qu'elle n'a pas été refaite.
 */
export function useLastFailure() {
  const [messages, setMessages] = useState<string[]>([]);

  const report: ReportFailure = useCallback((message, hasFailed) => {
    setMessages((current) => {
      const others = current.filter((other) => other !== message);
      return hasFailed ? [...others, message] : others;
    });
  }, []);

  return { message: messages.at(-1), report };
}
