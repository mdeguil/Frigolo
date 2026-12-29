import type { ComponentProps } from 'react';
import { Link } from 'react-router';

export function TextLink(props: Omit<ComponentProps<typeof Link>, 'className'>) {
  return (
    <Link
      className="inline-flex min-h-touch items-center rounded-control px-3 text-primary underline focus-visible:outline-2 focus-visible:outline-primary"
      {...props}
    />
  );
}
