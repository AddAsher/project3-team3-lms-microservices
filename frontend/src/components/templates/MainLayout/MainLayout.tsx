import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '../../organisms/Sidebar/Sidebar';
import { Topbar } from '../../organisms/Topbar/Topbar';
import { module6NavItems } from '../../../routes/routeRegistry';

const SIDEBAR_ID = 'app-sidebar';
const MODULE_6_SHOWCASE_QUERY = 'showcase=module6';

/** App shell for signed-in pages: Sidebar on the left, Topbar + page content on the right. */
export const MainLayout = ({ children }: { children?: ReactNode }) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const location = useLocation();
  const isModule6Showcase = new URLSearchParams(location.search).get('showcase') === 'module6';
  const presentationItems = module6NavItems.map((item) => ({
    ...item,
    path: `${item.path}?${MODULE_6_SHOWCASE_QUERY}`,
  }));
  const presentationHomePath = `/dashboard?${MODULE_6_SHOWCASE_QUERY}`;

  return (
    <div className="min-h-screen bg-page">
      <Sidebar
        id={SIDEBAR_ID}
        open={drawerOpen}
        onClose={closeDrawer}
        items={isModule6Showcase ? presentationItems : undefined}
        homePath={isModule6Showcase ? presentationHomePath : '/'}
        brandLabel={isModule6Showcase ? 'Module 6' : 'LMS'}
      />
      <div className="flex min-h-screen flex-col lg:pl-64">
        <Topbar
          sidebarId={SIDEBAR_ID}
          menuOpen={drawerOpen}
          onMenuClick={() => setDrawerOpen(true)}
          notificationsPath={
            isModule6Showcase ? `/notifications?${MODULE_6_SHOWCASE_QUERY}` : '/notifications'
          }
          presentationMode={isModule6Showcase}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">{children ?? <Outlet />}</main>
      </div>
    </div>
  );
};
