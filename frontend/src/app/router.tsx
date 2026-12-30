import { createBrowserRouter, Navigate } from 'react-router';
import { AccountPage, LoginPage, RequireAccount } from '@/features/auth';
import { AppLayout } from './AppLayout';
import { ListPage } from './ListPage';
import { ListsLayout } from './ListsLayout';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAccount />,
    children: [
      {
        element: <AppLayout />,
        children: [
          {
            element: <ListsLayout />,
            children: [
              { path: '/', element: null },
              { path: '/lists/:listId', element: <ListPage /> },
            ],
          },
          { path: '/account', element: <AccountPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
