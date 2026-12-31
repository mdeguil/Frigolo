import { type ComponentProps, type MouseEvent, type PointerEvent, useRef } from 'react';
import { Button } from './Button';
import { useSteady } from './useSteady';

interface DangerButtonProps
  extends Omit<
    ComponentProps<typeof Button>,
    'ref' | 'variant' | 'onClick' | 'onPointerDown' | 'onMouseDown'
  > {
  onPress: () => void;
}

/** Un bouton qui supprime : seul un appui qui le visait compte. Il ne vient pas d'arriver sous le doigt. */
export function DangerButton({ onPress, ...props }: DangerButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const isSteady = useSteady(button);
  /** Chromium attire vers le bouton un doigt posé jusqu'à une quinzaine de pixels à côté. */
  const isBeside = useRef(false);

  function handlePointerDown({ clientX, clientY, currentTarget }: PointerEvent) {
    isBeside.current = !currentTarget.contains(document.elementFromPoint(clientX, clientY));
  }

  // Un appui refusé ne prend pas le focus au champ en cours de saisie : Entrée supprimerait.
  function handleMouseDown(event: MouseEvent) {
    event.preventDefault();
  }

  function handleClick({ detail }: MouseEvent) {
    const isAimed = !isBeside.current && isSteady();
    isBeside.current = false;
    // `detail` vaut 0 au clavier, qui ne vise pas un endroit.
    if (detail !== 0 && !isAimed) return;
    // Ce qui part avec le focus sait le rendre.
    button.current?.focus({ preventScroll: true });
    onPress();
  }

  return (
    <Button
      {...props}
      ref={button}
      variant="danger"
      onPointerDown={handlePointerDown}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    />
  );
}
