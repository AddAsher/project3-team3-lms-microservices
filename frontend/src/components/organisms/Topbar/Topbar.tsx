import { useEffect, useId, useRef, useState } from 'react';
import { Bell, LogOut, Menu, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { sortRoles } from '../../../auth/roles';
import {
  IS_DEV,
  MOCK_ASSISTANT,
  MOCK_CONTENT,
  MOCK_COURSE,
  MOCK_ENROLMENT,
  MOCK_IDENTITY,
  MOCK_NOTIFICATION,
  MOCK_REVIEW,
} from '../../../services/env';

/** Modules running on mock data (VITE_MOCK_<MODULE>), shown in dev so nobody demos a mock by accident. */
const mockSwitches = () =>
  [
    ['identity', MOCK_IDENTITY],
    ['course', MOCK_COURSE],
    ['content', MOCK_CONTENT],
    ['enrolment', MOCK_ENROLMENT],
    ['review', MOCK_REVIEW],
    ['notification', MOCK_NOTIFICATION],
    ['assistant', MOCK_ASSISTANT],
  ] as const;
import { Avatar, Badge, RoleBadge } from '../../atoms';
import { DevRoleSwitcher } from '../DevRoleSwitcher/DevRoleSwitcher';

export interface TopbarProps {
  /** Opens the mobile sidebar drawer. */
  onMenuClick: () => void;
  /** Whether the drawer is open (for aria-expanded on the menu button). */
  menuOpen?: boolean;
  /** id of the sidebar element the menu button controls. */
  sidebarId?: string;
  /** Keeps Module 6 navigation focused during its presentation mode. */
  presentationMode?: boolean;
  /** Destination for the notification shortcut. */
  notificationsPath?: string;
}

const iconButton =
  'rounded-full p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400';

const menuItem =
  'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-gray-700 ' +
  'hover:bg-primary-50 hover:text-primary-700 focus-visible:outline-none focus-visible:ring-2 ' +
  'focus-visible:ring-primary-400';

/**
 * Slim top bar: drawer toggle (small screens), notifications, dev role switcher (dev + mock API
 * only), user menu.
 * Dev builds that use the in-memory identity mock show a "Mock API" badge so nobody demos the
 * mock by mistake; production builds never show it.
 */
export const Topbar = ({
  onMenuClick,
  menuOpen = false,
  sidebarId = 'app-sidebar',
  presentationMode = false,
  notificationsPath = '/notifications',
}: TopbarProps) => {
  const { user, logout, isInitializing } = useAuth();
  const navigate = useNavigate();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!userMenuOpen) return;
    const handlePointer = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setUserMenuOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [userMenuOpen]);

  const handleLogout = () => {
    setUserMenuOpen(false);
    void logout();
    navigate('/login', { replace: true });
  };

  const fullName = user ? `${user.firstName} ${user.lastName}` : '';
  const switches = mockSwitches();
  const mocked = switches.filter(([, on]) => on).map(([name]) => name);

  return (
    <header className="mx-4 mt-4 flex h-16 items-center gap-2 rounded-card bg-surface px-4 shadow-card sm:mx-6">
      <button
        type="button"
        aria-label="Open menu"
        aria-expanded={menuOpen}
        aria-controls={sidebarId}
        onClick={onMenuClick}
        className={`${iconButton} lg:hidden`}
      >
        <Menu aria-hidden="true" className="h-5 w-5" />
      </button>

      <div className="flex-1" />

      {IS_DEV && mocked.length > 0 && (
        <Badge
          variant="amber"
          title={`Mock data (VITE_MOCK_<MODULE>, docs/FRONTEND.md): ${mocked.join(', ')}`}
        >
          Mock: {mocked.length === switches.length ? 'all' : mocked.join(', ')}
        </Badge>
      )}
      {/* Identity mock only: with the real API a role changes when an admin changes it. */}
      {IS_DEV && MOCK_IDENTITY && !presentationMode && <DevRoleSwitcher />}

      {user ? (
        <>
          <Link to={notificationsPath} aria-label="Notifications" className={iconButton}>
            <Bell aria-hidden="true" className="h-5 w-5" />
          </Link>

          <div className="hidden flex-col items-end sm:flex">
            <span className="text-sm font-medium text-gray-900">{fullName}</span>
            <span className="flex gap-1">
              {sortRoles(user.roles).map((role) => (
                <RoleBadge key={role} role={role} />
              ))}
            </span>
          </div>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              aria-label="User menu"
              aria-haspopup="true"
              aria-expanded={userMenuOpen}
              aria-controls={menuId}
              onClick={() => setUserMenuOpen((open) => !open)}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
            >
              <Avatar name={fullName} />
            </button>
            {userMenuOpen && (
              <div
                id={menuId}
                className="absolute right-0 z-20 mt-2 w-56 rounded-card bg-surface p-2 shadow-card ring-1 ring-gray-200"
              >
                <div className="border-b border-gray-200 px-3 pt-1 pb-2">
                  <p className="text-sm font-medium text-gray-900">{fullName}</p>
                  <p className="truncate text-xs text-gray-400">{user.email}</p>
                </div>
                <ul className="pt-2">
                  {!presentationMode && (
                    <li>
                      <Link
                        to="/profile"
                        className={menuItem}
                        onClick={() => setUserMenuOpen(false)}
                      >
                        <UserRound aria-hidden="true" className="h-4 w-4" />
                        Profile
                      </Link>
                    </li>
                  )}
                  <li>
                    <button type="button" className={menuItem} onClick={handleLogout}>
                      <LogOut aria-hidden="true" className="h-4 w-4" />
                      Logout
                    </button>
                  </li>
                </ul>
              </div>
            )}
          </div>
        </>
      ) : (
        !isInitializing && (
          <Link
            to="/login"
            className="text-sm font-medium text-primary-600 hover:text-primary-700 hover:underline"
          >
            Log in
          </Link>
        )
      )}
    </header>
  );
};
