import type { ReactNode } from 'react';
import { GraduationCap } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { Card } from '../../atoms';

/** Centred card layout for login/register pages. No Sidebar or Topbar. */
export const AuthLayout = ({ children }: { children?: ReactNode }) => (
  <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-page p-6">
    <p className="flex items-center gap-2 text-3xl font-bold text-gray-900">
      <GraduationCap aria-hidden="true" className="h-8 w-8 text-primary-500" />
      LMS
    </p>
    <Card className="w-full max-w-md sm:p-8">{children ?? <Outlet />}</Card>
  </main>
);
