import type { ComponentProps } from 'react';

/** Une des deux parties de l'écran : « À prendre » ou le panier. */
export function ItemList(props: Omit<ComponentProps<'ul'>, 'className'>) {
  return (
    <ul
      className="flex flex-col divide-y divide-ink-muted/20 rounded-card bg-surface shadow"
      {...props}
    />
  );
}
