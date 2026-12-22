import { createBrowserRouter, Navigate } from 'react-router';
import { HomePage } from './HomePage';

export const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);
