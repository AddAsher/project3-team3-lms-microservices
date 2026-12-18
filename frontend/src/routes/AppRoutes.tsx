import { Route, Routes } from 'react-router-dom';
import { AuthLayout } from '../components/templates/AuthLayout/AuthLayout';
import { MainLayout } from '../components/templates/MainLayout/MainLayout';
import NotFoundPage from '../pages/common/NotFoundPage';
import { ProtectedRoute } from './ProtectedRoute';
import { allRoutes } from './routeRegistry';
import type { AppRoute } from './types';

// Integration-owned (M1). Modules add routes in src/routes/<module>Routes.tsx, never here.
// "/" (Dashboard) and "/unauthorized" live in commonRoutes.tsx.

function renderRoute(route: AppRoute) {
  const element = route.public ? (
    route.element
  ) : (
    <ProtectedRoute roles={route.roles}>{route.element}</ProtectedRoute>
  );
  return <Route key={route.path} path={route.path} element={element} />;
}

const authRoutes = allRoutes.filter((route) => route.layout === 'auth');
const mainRoutes = allRoutes.filter((route) => route.layout !== 'auth');

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>{authRoutes.map(renderRoute)}</Route>
      <Route element={<MainLayout />}>
        {mainRoutes.map(renderRoute)}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
