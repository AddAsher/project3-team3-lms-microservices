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
import type { Role, User } from '../../types/auth';
import { errorNotice, userAdminErrorMessage } from './authMessages';
import type { ErrorNotice } from './authMessages';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 300;

type StatusFilter = '' | 'active' | 'inactive';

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

/** /admin/users — ADMIN only: list, search, filter, page, change role, (de)activate. */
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
  const [roleBusyId, setRoleBusyId] = useState<number | null>(null);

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
      ...(status && { active: status === 'active' }),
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

  const changeRole = async (target: User, newRole: Role) => {
    setNotice(null);
    setRoleBusyId(target.id);
    try {
      const updated = await identityService.updateUserRole(target.id, newRole);
      replaceRow(updated);
      setNotice({ variant: 'success', message: `${fullName(updated)} is now ${updated.role}.` });
    } catch (error) {
      setNotice({
        variant: 'error',
        ...errorNotice(error, userAdminErrorMessage(error, fullName(target))),
      });
    } finally {
      setRoleBusyId(null);
    }
  };

  const confirmStatusChange = async (target: User) => {
    const activate = !target.isActive;
    setConfirmBusy(true);
    setNotice(null);
    try {
      const updated = await identityService.setUserActive(target.id, activate);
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
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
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
                    Role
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
                        <Select
                          aria-label={`Role for ${name}`}
                          className="py-1"
                          value={row.role}
                          disabled={isMe || roleBusyId === row.id}
                          title={isMe ? "You can't change your own role" : undefined}
                          onChange={(event) => changeRole(row, event.target.value as Role)}
                        >
                          {ROLES.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-6 py-3">
                        <Badge variant={row.isActive ? 'green' : 'red'}>
                          {row.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-6 py-3 text-right">
                        <Button
                          size="sm"
                          variant={row.isActive ? 'danger' : 'secondary'}
                          aria-label={`${row.isActive ? 'Deactivate' : 'Activate'} ${name}`}
                          disabled={isMe}
                          title={isMe ? "You can't deactivate yourself" : undefined}
                          onClick={() => setConfirmTarget(row)}
                        >
                          {row.isActive ? 'Deactivate' : 'Activate'}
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
            ? `${confirmTarget.isActive ? 'Deactivate' : 'Activate'} ${fullName(confirmTarget)}?`
            : ''
        }
        message={
          confirmTarget?.isActive
            ? "They won't be able to log in until an admin activates the account again. Their data is kept (soft delete)."
            : 'They will be able to log in again.'
        }
        confirmLabel={confirmTarget?.isActive ? 'Deactivate' : 'Activate'}
        confirmVariant={confirmTarget?.isActive ? 'danger' : 'primary'}
        busy={confirmBusy}
        // The dialog only renders (and can confirm) while confirmTarget is set.
        onConfirm={() => confirmStatusChange(confirmTarget!)}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
