import { useId, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { isApiError } from '../../../api/errors';
import { primaryRole } from '../../../auth/roles';
import { ROLES } from '../../../types/auth';
import type { Role } from '../../../types/auth';

/**
 * Dev + mock API only: log in as the demo account of another role in one click (uses the login
 * flow). Rendered by Topbar when IS_DEV && MOCK_IDENTITY; renders nothing when devLoginAs is
 * unavailable. With the real API a role only changes through log out → log in (new JWT).
 */
export const DevRoleSwitcher = () => {
  const { user, devLoginAs } = useAuth();
  const id = useId();
  const [error, setError] = useState<string | null>(null);

  if (!devLoginAs) return null;

  const handleChange = async (role: Role) => {
    setError(null);
    try {
      await devLoginAs(role);
    } catch (caught) {
      setError(isApiError(caught) ? caught.message : 'Switch failed');
    }
  };

  return (
    <div className="flex items-center gap-2 rounded-md border border-dashed border-amber-400 bg-amber-50 px-2 py-1">
      <label htmlFor={id} className="text-xs font-medium text-amber-800">
        Dev role
      </label>
      <select
        id={id}
        className="rounded border border-amber-300 bg-surface px-1 py-0.5 text-xs text-gray-800"
        value={user ? primaryRole(user) : ''}
        onChange={(event) => handleChange(event.target.value as Role)}
      >
        {!user && (
          <option value="" disabled>
            Choose…
          </option>
        )}
        {ROLES.map((role) => (
          <option key={role} value={role}>
            {role}
          </option>
        ))}
      </select>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
    </div>
  );
};
