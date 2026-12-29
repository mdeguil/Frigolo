import './test/fake-locks';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sans `globals: true`, Testing Library ne démonte pas les composants entre deux tests.
afterEach(cleanup);
