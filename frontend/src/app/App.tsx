import { PowerSyncContext } from '@powersync/react';
import { RouterProvider } from 'react-router/dom';
import { db } from '@/data/db';
import { UpdateBanner } from '@/features/app-update';
import { router } from './router';

export function App() {
  return (
    <PowerSyncContext.Provider value={db}>
      <UpdateBanner />
      <RouterProvider router={router} />
    </PowerSyncContext.Provider>
  );
}
