import { useParams } from 'react-router';
import { ListContent } from './ListContent';

export function ListPage() {
  const { listId = '' } = useParams();
  // Changer de liste remet tout à zéro : saisie en cours, menu, confirmation.
  return <ListContent key={listId} listId={listId} />;
}
