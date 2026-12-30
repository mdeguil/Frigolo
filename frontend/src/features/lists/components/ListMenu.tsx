import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/ui/Button';

interface ListMenuProps {
  buttonRef: RefObject<HTMLButtonElement | null>;
  describedBy: string;
  onRename: () => void;
  onDelete: () => void;
}

/** Deux boutons sous ⋯, et non un `role="menu"` : ils se parcourent avec Tab. */
export function ListMenu({ buttonRef, describedBy, onRename, onDelete }: ListMenuProps) {
  const [isOpen, setOpen] = useState(false);
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  // Sur le document : après un appui, Safari ne laisse pas le focus sur les boutons.
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    // Le focus parti au clavier ferme aussi le menu.
    function handleFocus({ target }: FocusEvent) {
      if (target instanceof Node && !container.current?.contains(target)) setOpen(false);
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocus);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocus);
    };
  }, [isOpen, buttonRef]);

  return (
    <div ref={container} className="relative shrink-0">
      <Button
        ref={buttonRef}
        variant="secondary"
        className="min-w-touch text-xl"
        aria-label="Options de la liste"
        aria-describedby={describedBy}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => {
          // Safari ne le donne pas au bouton touché.
          buttonRef.current?.focus();
          setOpen(!isOpen);
        }}
      >
        <span aria-hidden="true">⋯</span>
      </Button>
      {isOpen && (
        <>
          {/* Un appui ailleurs ferme le menu, sans rien déclencher dessous. `cursor-pointer` : sans lui,
              iOS n'envoie pas de clic à un élément inerte. */}
          <div
            aria-hidden="true"
            data-testid="menu-backdrop"
            className="fixed inset-0 z-10 cursor-pointer"
            onClick={close}
          />
          <div
            id={panelId}
            className="absolute top-full right-0 z-20 mt-1 flex w-52 flex-col gap-2 rounded-card bg-surface p-2 shadow-lg"
          >
            <Button variant="secondary" aria-describedby={describedBy} onClick={onRename}>
              Renommer
            </Button>
            <Button variant="secondary" aria-describedby={describedBy} onClick={onDelete}>
              Supprimer la liste
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
