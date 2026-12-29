import { RouterProvider } from 'react-router/dom';
import { UpdateBanner } from '@/features/app-update';
import { router } from './router';

export function App() {
  return (
    <>
      <UpdateBanner />
      <RouterProvider router={router} />
    </>
  );
}
