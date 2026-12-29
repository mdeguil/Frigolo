/** Le serveur, vu de l'app : `fetch` répond comme lui à des envois sans refus. Chaque réponse se remplace. */
import type {
  PullRequest,
  PullResponse,
  PushEntry,
  PushRequest,
  PushResponse,
} from '@frigolo/shared';

type Answer<Message> = Message | Response | Promise<Message | Response>;

export function createFakeSyncServer() {
  const lastSeqs = new Map<string, number>();
  const server = {
    /** `push`, `pull` ou `get-session`, dans l'ordre des demandes. */
    routes: [] as string[],
    pushes: [] as PushRequest[],
    pulls: [] as PullRequest[],
    /** Les modifications prises en compte. Le serveur ignore un numéro déjà vu pour cet appareil. */
    applied: [] as PushEntry[],

    onPush({ clientId, entries }: PushRequest): Answer<PushResponse> {
      const known = lastSeqs.get(clientId) ?? 0;
      server.applied.push(...entries.filter(({ seq }) => seq > known));
      const lastSeq = Math.max(known, ...entries.map(({ seq }) => seq));
      lastSeqs.set(clientId, lastSeq);
      return { lastSeq, refused: [] };
    },
    onPull(_request: PullRequest): Answer<PullResponse> {
      return { lists: [], removed: [] };
    },
    onSession(): Answer<unknown> {
      return null;
    },

    async fetch(address: RequestInfo | URL, options?: RequestInit): Promise<Response> {
      const route = String(address).split('/').at(-1) ?? '';
      server.routes.push(route);
      const answer = await respond(route, options);
      return answer instanceof Response ? answer : Response.json(answer);
    },
  };

  function respond(route: string, options?: RequestInit): Answer<unknown> {
    if (route === 'get-session') return server.onSession();
    const message = JSON.parse(String(options?.body));
    if (route === 'push') {
      server.pushes.push(message);
      return server.onPush(message);
    }
    if (route === 'pull') {
      server.pulls.push(message);
      return server.onPull(message);
    }
    throw new Error(`Demande inattendue : ${route}`);
  }

  return server;
}

/** Une réponse qui n'arrive qu'à l'appel de `arrive`. */
export function hold<Message>(message: Message) {
  let arrive = () => {};
  const answer = new Promise<Message>((resolve) => {
    arrive = () => resolve(message);
  });
  return { answer, arrive };
}
