import { useEffect, useId, useState } from 'react';
import { Search } from 'lucide-react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ErrorReference,
  Input,
  Label,
  Select,
  Spinner,
} from '../../components/atoms';
import { ConfirmDialog } from '../../components/organisms/ConfirmDialog/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import { identityService } from '../../services/identityService';
import type { ListUsersParams } from '../../services/identityService';
import type { PageResponse } from '../../types/api';
import { ROLES } from '../../types/auth';
import type { Role, User, UserStatus } from '../../types/auth';
import { sortRoles } from '../../auth/roles';
import { errorNotice, userAdminErrorMessage } from './authMessages';
import type { ErrorNotice } from './authMessages';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 300;

type StatusFilter = '' | UserStatus;

interface LoadResult {
  /** Which query this result belongs to (so stale responses are ignored). */
  key: string;
  data?: PageResponse<User>;
  error?: ErrorNotice;
}

interface Notice extends ErrorNotice {
  variant: 'success' | 'error';
}

const fullName = (user: User) => `${user.firstName} ${user.lastName}`;
const isActive = (user: User) => user.status === 'ACTIVE';

/**
 * The Roles cell: the user's roles as badges, and for other users an "Edit" button that opens a
 * checkbox per role. A user always keeps at least one role (identity rejects an empty set).
 */
function RolesCell({
  user,
  name,
  disabled,
  busy,
  onSave,
}: {
  user: User;
  name: string;
  disabled: boolean;
  busy: boolean;
  onSave: (roles: Role[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Role[] | null>(null);
  const groupId = useId();

  if (draft === null) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        {sortRoles(user.roles).map((role) => (
          <Badge key={role} variant="primary">
            {role}
          </Badge>
        ))}
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Edit roles for ${name}`}
          disabled={disabled}
          title={disabled ? "You can't change your own roles" : undefined}
          onClick={() => setDraft([...user.roles])}
        >
          Edit
        </Button>
      </span>
    );
  }

  const unchanged =
    draft.length === user.roles.length && draft.every((role) => user.roles.includes(role));
  const toggle = (role: Role) =>
    setDraft((current) =>
      current!.includes(role) ? current!.filter((item) => item !== role) : [...current!, role],
    );

  return (
    <fieldset aria-labelledby={groupId} className="space-y-2">
      <legend id={groupId} className="sr-only">
        Roles for {name}
      </legend>
      <span className="flex flex-wrap gap-3">
        {ROLES.map((role) => (
          <label key={role} className="flex items-center gap-1 text-xs text-gray-700">
            <input
              type="checkbox"
              checked={draft.includes(role)}
              disabled={busy}
              onChange={() => toggle(role)}
            />
            {role}
          </label>
        ))}
      </span>
      {draft.length === 0 && (
        <p role="alert" className="text-xs text-red-700">
          Select at least one role.
        </p>
      )}
      <span className="flex gap-2">
        <Button
          size="sm"
          disabled={busy || draft.length === 0 || unchanged}
          onClick={async () => {
            if (await onSave(sortRoles(draft))) setDraft(null);
          }}
        >
          {busy ? 'Saving…' : 'Save roles'}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setDraft(null)}>
          Cancel
        </Button>
      </span>
    </fieldset>
  );
}

/** /admin/users — ADMIN only: list, search, filter, page, change roles, (de)activate. */
export default function UsersPage() {
  const { user: me } = useAuth();
  const ids = { search: useId(), role: useId(), status: useId() };

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<'' | Role>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [page, setPage] = useState(0);
  const [reloadCount, setReloadCount] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<User | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [roleBusyId, setRoleBusyId] = useState<string | null>(null);

  // Debounce the search box; a new search starts again at page 0.
  useEffect(() => {
    const next = searchInput.trim();
    if (next === search) return;
    const timer = setTimeout(() => {
      setSearch(next);
      setPage(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  const queryKey = [page, search, role, status, reloadCount].join('|');

  useEffect(() => {
    let cancelled = false;
    const query: ListUsersParams = {
      page,
      size: PAGE_SIZE,
      ...(search && { search }),
      ...(role && { role }),
      ...(status && { status }),
    };
    identityService
      .listUsers(query)
      .then((data) => !cancelled && setResult({ key: queryKey, data }))
      .catch((error) => !cancelled && setResult({ key: queryKey, error: errorNotice(error) }));
    return () => {
      cancelled = true;
    };
  }, [page, search, role, status, queryKey]);

  const loading = result?.key !== queryKey;
  const data = result?.data;

  // Rows (and so role/status actions) only exist once a page has loaded.
  const replaceRow = (updated: User) =>
    setResult((current) => {
      const loaded = current!.data!;
      return {
        ...current!,
        data: {
          ...loaded,
          content: loaded.content.map((row) => (row.id === updated.id ? updated : row)),
        },
      };
    });

  /** Replaces the target's role set; true when saved (the editor then closes). */
  const changeRoles = async (target: User, roles: Role[]): Promise<boolean> => {
    setNotice(null);
    setRoleBusyId(target.id);
    try {
      const updated = await identityService.updateUserRoles(target.id, roles);
      replaceRow(updated);
      setNotice({
        variant: 'success',
        message: `${fullName(updated)}'s roles are now ${sortRoles(updated.roles).join(', ')}. They will be asked to sign in again.`,
      });
      return true;
    } catch (error) {
      setNotice({
        variant: 'error',
        ...errorNotice(error, userAdminErrorMessage(error, fullName(target))),
      });
      return false;
    } finally {
      setRoleBusyId(null);
    }
  };

  const confirmStatusChange = async (target: User) => {
    const activate = !isActive(target);
    setConfirmBusy(true);
    setNotice(null);
    try {
      const updated = await identityService.setUserStatus(
        target.id,
        activate ? 'ACTIVE' : 'INACTIVE',
      );
      replaceRow(updated);
      setNotice({
        variant: 'success',
        message: `${fullName(updated)} was ${activate ? 'activated' : 'deactivated'}.`,
      });
    } catch (error) {
      setNotice({
        variant: 'error',
        ...errorNotice(error, userAdminErrorMessage(error, fullName(target))),
      });
    } finally {
      setConfirmBusy(false);
      setConfirmTarget(null);
    }
  };

  const from = data && data.totalElements > 0 ? data.page * data.size + 1 : 0;
  const to = data ? data.page * data.size + data.content.length : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">User administration</h1>
        <p className="mt-1 text-sm text-gray-600">
          Change roles and activate or deactivate accounts.
        </p>
      </div>

      {notice && (
        <div>
          <Alert variant={notice.variant}>{notice.message}</Alert>
          <ErrorReference traceId={notice.traceId} />
        </div>
      )}

      <Card className="p-0">
        <div className="flex flex-col gap-4 border-b border-gray-200 p-4 sm:flex-row sm:items-end sm:p-6">
          <div className="flex-1 space-y-1">
            <Label htmlFor={ids.search}>Search</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400"
              />
              <Input
                id={ids.search}
                type="search"
                placeholder="Name or email"
                className="pl-9"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor={ids.role}>Role</Label>
            <Select
              id={ids.role}
              className="w-full sm:w-40"
              value={role}
              onChange={(event) => {
                setRole(event.target.value as '' | Role);
                setPage(0);
              }}
            >
              <option value="">All roles</option>
              {ROLES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={ids.status}>Status</Label>
            <Select
              id={ids.status}
              className="w-full sm:w-36"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as StatusFilter);
                setPage(0);
              }}
            >
              <option value="">All</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </Select>
          </div>
        </div>

        {result?.error && !loading ? (
          <div className="space-y-3 p-6">
            <div>
              <Alert variant="error">Couldn't load users: {result.error.message}</Alert>
              <ErrorReference traceId={result.error.traceId} />
            </div>
            <Button variant="secondary" onClick={() => setReloadCount((count) => count + 1)}>
              Retry
            </Button>
          </div>
        ) : !data ? (
          <div className="flex justify-center p-12">
            <Spinner label="Loading users…" />
          </div>
        ) : data.totalElements === 0 && !loading ? (
          <p className="p-12 text-center text-sm text-gray-600">No users match your filters.</p>
        ) : (
          <div className="overflow-x-auto" aria-busy={loading}>
            <table
              className={['w-full min-w-[720px] text-left text-sm', loading && 'opacity-60']
                .filter(Boolean)
                .join(' ')}
            >
              <caption className="sr-only">Users</caption>
              <thead className="border-b border-gray-200 text-xs tracking-wide text-gray-500 uppercase">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-6 py-3 font-medium">
                    Email
                  </th>
                  <th scope="col" className="px-6 py-3 font-medium">
                    Roles
                  </th>
                  <th scope="col" className="px-6 py-3 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {data.content.map((row) => {
                  const isMe = row.id === me?.id;
                  const name = fullName(row);
                  return (
                    <tr key={row.id} className="hover:bg-gray-50">
                      <th scope="row" className="px-6 py-3 font-medium text-gray-900">
                        <span className="flex items-center gap-3">
                          <Avatar name={name} size="sm" />
                          {name}
                          {isMe && <Badge variant="primary">You</Badge>}
                        </span>
                      </th>
                      <td className="px-6 py-3 text-gray-600">{row.email}</td>
                      <td className="px-6 py-3">
                        <RolesCell
                          user={row}
                          name={name}
                          disabled={isMe}
                          busy={roleBusyId === row.id}
                          onSave={(roles) => changeRoles(row, roles)}
                        />
                      </td>
                      <td className="px-6 py-3">
                        <Badge variant={isActive(row) ? 'green' : 'red'}>
                          {isActive(row) ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-6 py-3 text-right">
                        <Button
                          size="sm"
                          variant={isActive(row) ? 'danger' : 'secondary'}
                          aria-label={`${isActive(row) ? 'Deactivate' : 'Activate'} ${name}`}
                          disabled={isMe}
                          title={isMe ? "You can't deactivate yourself" : undefined}
                          onClick={() => setConfirmTarget(row)}
                        >
                          {isActive(row) ? 'Deactivate' : 'Activate'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.totalElements > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-gray-200 p-4 sm:flex-row sm:px-6">
            <div className="flex items-center gap-2 text-sm text-gray-600" aria-live="polite">
              Showing {from}–{to} of {data.totalElements}
              {loading && <Spinner size="sm" label="Loading users…" />}
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={loading || data.page === 0}
                onClick={() => setPage(data.page - 1)}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={loading || data.page >= data.totalPages - 1}
                onClick={() => setPage(data.page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={
          confirmTarget
            ? `${isActive(confirmTarget) ? 'Deactivate' : 'Activate'} ${fullName(confirmTarget)}?`
            : ''
        }
        message={
          confirmTarget && isActive(confirmTarget)
            ? "They are signed out and can't sign in until an admin activates the account again. Their data is kept."
            : 'They will be able to sign in again (this also clears a lockout).'
        }
        confirmLabel={confirmTarget && isActive(confirmTarget) ? 'Deactivate' : 'Activate'}
        confirmVariant={confirmTarget && isActive(confirmTarget) ? 'danger' : 'primary'}
        busy={confirmBusy}
        // The dialog only renders (and can confirm) while confirmTarget is set.
        onConfirm={() => confirmStatusChange(confirmTarget!)}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
