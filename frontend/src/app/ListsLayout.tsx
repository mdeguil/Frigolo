import { Outlet, useParams } from 'react-router';
import { ListsPanel } from '@/features/lists';
import { useIgnoreRepeatedTap } from '@/ui/useIgnoreRepeatedTap';

/**
 * Les listes à gauche, la liste ouverte à droite. Un téléphone montre l'une ou l'autre : `hidden` la
 * retire aussi aux lecteurs d'écran.
 */
export function ListsLayout() {
  const isOpen = useParams().listId !== undefined;
  // Ici et non dans `ListPage` : après une suppression, le second appui tomberait sur « Mes listes ».
  const tapGuard = useIgnoreRepeatedTap();

  return (
    <main
      {...tapGuard}
      className="mx-auto flex w-full max-w-md flex-1 flex-col p-6 pb-page-bottom md:max-w-4xl md:flex-row md:items-start md:gap-8"
    >
      <div className={`${isOpen ? 'hidden md:block' : ''} min-w-0 md:w-72 md:shrink-0`}>
        <ListsPanel isBeside={isOpen} />
      </div>
      {/* Toute la hauteur : la barre d'ajout reste en bas, même sous une liste courte ou un long titre. */}
      <div
        className={`${isOpen ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col gap-6 md:self-stretch`}
      >
        {isOpen ? (
          <Outlet />
        ) : (
          <p className="text-ink-muted">Choisis une liste pour voir ses articles.</p>
        )}
      </div>
    </main>
  );
}
