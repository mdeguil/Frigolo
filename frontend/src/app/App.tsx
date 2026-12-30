import { RouterProvider } from 'react-router/dom';
import { UpdateBanner } from '@/features/app-update';
import { useIgnoreRepeatedTap } from '@/ui/useIgnoreRepeatedTap';
import { router } from './router';

export function App() {
  // Autour de tout : quand un message ou un écran s'en va, le second appui tombe sur ce qui a pris sa place.
  const tapGuard = useIgnoreRepeatedTap();

  return (
    <div {...tapGuard}>
      <UpdateBanner />
      <RouterProvider router={router} />
    </div>
  );
}
