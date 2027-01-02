import type { ComponentProps } from 'react';

// Des variantes, car deux classes Tailwind contraires ne se remplacent pas l'une l'autre.
const variants = {
  primary: 'bg-primary text-on-primary',
  secondary: 'border border-primary bg-surface text-primary',
  danger: 'bg-danger text-on-danger',
};

interface ButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof variants;
}

export function Button({
  className = '',
  type = 'button',
  variant = 'primary',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`min-h-touch rounded-control px-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 aria-disabled:opacity-60 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
