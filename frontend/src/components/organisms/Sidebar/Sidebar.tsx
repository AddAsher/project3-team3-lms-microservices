import { useRef } from 'react';
import { GraduationCap, LayoutGrid, X } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import { navItemsForRoles, navItems as registryNavItems } from '../../../routes/routeRegistry';
import type { NavItem } from '../../../routes/types';

export interface SidebarProps {
  /** Mobile drawer state (below `lg`). On `lg` and up the sidebar is always shown. */
  open: boolean;
  /** Closes the mobile drawer (link clicked, Escape, backdrop, close button). */
  onClose: () => void;
  /** DOM id, so the Topbar's menu button can point at it with aria-controls. */
  id?: string;
  /** Links to consider; defaults to the route registry. Filtered by the user's roles. */
  items?: NavItem[];
  /** Link and label for the brand at the top of the sidebar. */
  homePath?: string;
  brandLabel?: string;
}

/** Left app navigation built from the route registry, filtered by role. */
export const Sidebar = ({
  open,
  onClose,
  id = 'app-sidebar',
  items = registryNavItems,
  homePath = '/',
  brandLabel = 'LMS',
}: SidebarProps) => {
  const { user } = useAuth();
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });

  const visibleItems = navItemsForRoles(items, user?.roles);

  return (
    <>
      {open && (
        <div
          data-testid="sidebar-backdrop"
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-gray-900/40 lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        id={id}
        ref={panelRef}
        aria-label="Sidebar"
        className={[
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-surface shadow-card',
          'transition-[transform,visibility] duration-200 lg:visible lg:translate-x-0',
          open ? 'translate-x-0' : 'invisible -translate-x-full',
        ].join(' ')}
      >
        <div className="flex h-16 items-center justify-between px-6">
          <Link
            to={homePath}
            onClick={onClose}
            className="flex items-center gap-2 text-2xl font-bold text-gray-900"
          >
            <GraduationCap aria-hidden="true" className="h-7 w-7 text-primary-500" />
            {brandLabel}
          </Link>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close menu"
            onClick={onClose}
            className="rounded-md p-1 text-gray-500 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 lg:hidden"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        {visibleItems.length > 0 && (
          <nav aria-label="Main" className="flex-1 overflow-y-auto px-4 py-2">
            <ul className="space-y-1">
              {visibleItems.map(({ path, label, icon: Icon = LayoutGrid }) => (
                <li key={path}>
                  <NavLink
                    to={path}
                    end={path === '/'}
                    onClick={onClose}
                    className={({ isActive }) =>
                      [
                        'relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400',
                        isActive
                          ? 'bg-primary-50 text-primary-700'
                          : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
                      ].join(' ')
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-1 -left-4 w-1 rounded-r bg-primary-600"
                          />
                        )}
                        <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
                        {label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </aside>
    </>
  );
};
