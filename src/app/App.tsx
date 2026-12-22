import { PowerSyncContext } from '@powersync/react';
import { RouterProvider } from 'react-router/dom';
import { db } from '@/data/db';
import { router } from './router';
import { UpdateBanner } from './UpdateBanner';

export function App() {
  return (
    <PowerSyncContext.Provider value={db}>
      <UpdateBanner />
      <RouterProvider router={router} />
    </PowerSyncContext.Provider>
  );
}
