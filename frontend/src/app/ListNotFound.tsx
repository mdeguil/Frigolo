import { useRef } from 'react';
import { TextLink } from '@/ui/TextLink';
import { useFocusOnOpen } from '@/ui/useFocusOnOpen';

/** Liste supprimée, ou adresse fausse. */
export function ListNotFound() {
  const title = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(title);

  return (
    <div className="flex flex-col items-start gap-3">
      <h1 ref={title} tabIndex={-1} className="font-display text-3xl text-primary">
        Cette liste n'existe plus.
      </h1>
      {/* Le texte du lien, à l'aplomb du titre. */}
      <div className="-ml-3">
        <TextLink to="/">Mes listes</TextLink>
      </div>
    </div>
  );
}
