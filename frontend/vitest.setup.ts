import './test/fake-locks';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sans `globals: true`, Testing Library ne démonte pas les composants entre deux tests.
afterEach(cleanup);

// jsdom n'a pas de mise en page, donc pas `elementFromPoint` : un appui touche ce qu'il vise.
let touched: Element | null = null;
window.addEventListener(
  'pointerdown',
  ({ target }) => {
    touched = target instanceof Element ? target : null;
  },
  true,
);
document.elementFromPoint = () => touched;
