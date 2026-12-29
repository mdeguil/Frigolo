import type { ComponentProps } from 'react';

export function TextField({ className = '', ...props }: ComponentProps<'input'>) {
  return (
    <input
      type="text"
      className={`min-h-touch min-w-0 rounded-control border border-primary bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
      {...props}
    />
  );
}
