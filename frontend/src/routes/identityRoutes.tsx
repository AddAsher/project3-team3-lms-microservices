// M1 — Identity, Users & Roles. Only M1 edits this file.
import { UserCog, UserRound } from 'lucide-react';
import LoginPage from '../pages/identity/LoginPage';
import ProfilePage from '../pages/identity/ProfilePage';
import RegisterPage from '../pages/identity/RegisterPage';
import UsersPage from '../pages/identity/UsersPage';
import type { AppRoute } from './types';

export const identityRoutes: AppRoute[] = [
  { path: '/login', element: <LoginPage />, public: true, layout: 'auth' },
  { path: '/register', element: <RegisterPage />, public: true, layout: 'auth' },
  {
    path: '/profile',
    element: <ProfilePage />,
    nav: { label: 'Profile', order: 100, icon: UserRound },
  },
  {
    path: '/admin/users',
    element: <UsersPage />,
    roles: ['ADMIN'],
    nav: { label: 'Users', order: 90, icon: UserCog },
  },
];
