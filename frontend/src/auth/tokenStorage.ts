/*
 * Where the session's tokens live (P3, ASSUMPTIONS D-24; P2's rule kept: never localStorage).
 * - Access token (15 min) and its expiry: in memory only (a module variable). A page reload loses
 *   it; the app then gets a new one with the refresh token.
 * - Refresh token (7 days, single use) and its expiry: in memory, mirrored to sessionStorage, so a
 *   reload in the same tab stays signed in while closing the tab signs out.
 * - Never localStorage: it survives browser restarts and is shared by every tab.
 * - An expired refresh token is treated as absent and removed. An expired access token is still
 *   returned: the gateway answers 401 INVALID_TOKEN and apiClient refreshes and retries.
 * Never throws (storage can be disabled, e.g. in some private-browsing modes).
 */
const REFRESH_KEY = 'lms.refresh';
/** P2 keys that must not linger: 'lms.session' held an access token in sessionStorage. */
const LEGACY_SESSION_KEYS = ['lms.session'];
const LEGACY_LOCAL_KEYS = ['lms.token', 'lms.mockRole'];

/** What login and refresh return, minus the user (identity-service LoginResponse). */
export interface SessionTokens {
  accessToken: string;
  /** Access token expiry, epoch ms. */
  expiresAt: number;
  refreshToken: string;
  /** Refresh token expiry, epoch ms. */
  refreshExpiresAt: number;
}

interface StoredRefresh {
  refreshToken: string;
  refreshExpiresAt: number;
}

let access: { accessToken: string; expiresAt: number } | null = null;
let refresh: StoredRefresh | null = null;

function removeLegacyKeys(): void {
  try {
    LEGACY_SESSION_KEYS.forEach((key) => sessionStorage.removeItem(key));
    LEGACY_LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // storage unavailable: nothing to migrate
  }
}

function loadRefresh(): StoredRefresh | null {
  removeLegacyKeys();
  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(REFRESH_KEY) ?? 'null',
    ) as Partial<StoredRefresh> | null;
    if (
      parsed &&
      typeof parsed.refreshToken === 'string' &&
      typeof parsed.refreshExpiresAt === 'number'
    ) {
      return { refreshToken: parsed.refreshToken, refreshExpiresAt: parsed.refreshExpiresAt };
    }
  } catch {
    // unreadable or corrupt: treat as signed out
  }
  return null;
}

function currentRefresh(): StoredRefresh | null {
  refresh ??= loadRefresh();
  if (refresh && refresh.refreshExpiresAt <= Date.now()) tokenStorage.clear();
  return refresh;
}

export const tokenStorage = {
  /** The access token (memory only), or null. Returned even when expired (see above). */
  getAccessToken(): string | null {
    return access?.accessToken ?? null;
  },
  /** When the access token expires (epoch ms), or null. */
  getAccessExpiresAt(): number | null {
    return access?.expiresAt ?? null;
  },
  /** The refresh token, or null when there is none or it has expired. */
  getRefreshToken(): string | null {
    return currentRefresh()?.refreshToken ?? null;
  },
  /** Stores a login or refresh result: access token in memory, refresh token also in sessionStorage. */
  setSession({ accessToken, expiresAt, refreshToken, refreshExpiresAt }: SessionTokens): void {
    access = { accessToken, expiresAt };
    refresh = { refreshToken, refreshExpiresAt };
    try {
      sessionStorage.setItem(REFRESH_KEY, JSON.stringify(refresh));
    } catch {
      // storage unavailable: the session just won't survive a reload
    }
  },
  /** Forgets both tokens. */
  clear(): void {
    access = null;
    refresh = null;
    try {
      sessionStorage.removeItem(REFRESH_KEY);
    } catch {
      // storage unavailable: nothing to clear
    }
  },
};
