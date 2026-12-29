import { createBrowserRouter, Navigate } from 'react-router';
import { AccountPage, LoginPage, RequireAccount } from '@/features/auth';
import { ListsPage } from '@/features/lists';
import { AppLayout } from './AppLayout';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAccount />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: <ListsPage /> },
          { path: '/account', element: <AccountPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
