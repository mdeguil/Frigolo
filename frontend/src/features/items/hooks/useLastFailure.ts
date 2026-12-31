import { useState } from 'react';

/**
 * Un seul message d'échec à la fois : le plus récent. Celui d'une autre action revient quand il part, tant
 * qu'elle n'a pas été refaite.
 */
export function useLastFailure() {
  const [messages, setMessages] = useState<string[]>([]);

  function report(message: string, hasFailed: boolean) {
    setMessages((current) => {
      const others = current.filter((other) => other !== message);
      return hasFailed ? [...others, message] : others;
    });
  }

  return { message: messages.at(-1), report };
}
