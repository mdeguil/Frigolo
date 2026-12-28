import { Link, type LinkProps } from 'react-router';

export function TextLink(props: Omit<LinkProps, 'className'>) {
  return (
    <Link
      className="inline-flex min-h-touch items-center rounded-control px-3 text-primary underline focus-visible:outline-2 focus-visible:outline-primary"
      {...props}
    />
  );
}
