import { useCallback, useRef, useState } from 'react';
import type { Item } from '../queries';

/** Une demande de modifier un article. Une nouvelle demande redonne le focus au formulaire déjà ouvert. */
export interface EditRequest {
  itemId: string;
}

/** Où en est le formulaire ouvert. */
export interface Draft {
  /** Un texte tapé serait perdu. */
  hasChanges: boolean;
  /** Supprimé ici, et non sur un autre appareil. */
  isDeleting: boolean;
}

/** Un seul article à la fois est en cours de modification. */
export function useEditing(items: Item[]) {
  const [lastRequest, setRequest] = useState<EditRequest>();
  const draft = useRef<Draft>({ hasChanges: false, isDeleting: false });

  // Un article supprimé emporte son formulaire.
  const request = items.some(({ id }) => id === lastRequest?.itemId) ? lastRequest : undefined;

  /** Ouvre le formulaire d'un article, sauf si celui déjà ouvert contient un texte tapé. */
  function open(itemId: string) {
    setRequest({ itemId: request && draft.current.hasChanges ? request.itemId : itemId });
  }

  /** Une écriture peut finir après l'ouverture d'un autre formulaire : celui-là reste. */
  function close(itemId: string) {
    setRequest((current) => (current?.itemId === itemId ? undefined : current));
  }

  const reportDraft = useCallback((current: Draft) => {
    draft.current = current;
  }, []);

  /** À demander au moment où la ligne quitte l'écran. */
  const isDeletedElsewhere = (itemId: string) =>
    request?.itemId === itemId && !draft.current.isDeleting;

  return { request, open, close, reportDraft, isDeletedElsewhere };
}
