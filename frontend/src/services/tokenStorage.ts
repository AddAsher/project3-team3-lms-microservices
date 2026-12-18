/*
 * Where the auth token lives (see docs/security/token-storage.md).
 * - In memory first (a module variable), mirrored to sessionStorage so a refresh in the same tab
 *   stays logged in, while closing the tab (or opening a new one) logs you out.
 * - Never localStorage: it survives browser restarts and is shared by every tab.
 * - An expired token is treated as absent and removed.
 * Never throws (storage can be disabled, e.g. in some private-browsing modes).
 */
const SESSION_KEY = 'lms.session';
/** Old M0 keys (token + mock role) that must not linger in localStorage. */
const LEGACY_LOCAL_KEYS = ['lms.token', 'lms.mockRole'];

interface StoredSession {
  token: string;
  /** Epoch ms; null = no expiry known (e.g. a token set by a test). */
  expiresAt: number | null;
}

let memory: StoredSession | null = null;

function removeLegacyKeys(): void {
  try {
    LEGACY_LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // storage unavailable: nothing to migrate
  }
}

function loadFromSessionStorage(): StoredSession | null {
  removeLegacyKeys();
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
    const session = parsed as Partial<StoredSession> | null;
    if (
      session &&
      typeof session.token === 'string' &&
      (session.expiresAt === null || typeof session.expiresAt === 'number')
    ) {
      return { token: session.token, expiresAt: session.expiresAt };
    }
  } catch {
    // unreadable or corrupt: treat as logged out
  }
  return null;
}

function current(): StoredSession | null {
  memory ??= loadFromSessionStorage();
  if (memory && memory.expiresAt !== null && memory.expiresAt <= Date.now()) {
    tokenStorage.clear();
  }
  return memory;
}

export const tokenStorage = {
  /** The token, or null when there is none or it has expired. */
  get(): string | null {
    return current()?.token ?? null;
  },
  /** When the stored token expires (epoch ms), or null. */
  getExpiresAt(): number | null {
    return current()?.expiresAt ?? null;
  },
  set(token: string, expiresAt?: number): void {
    memory = { token, expiresAt: expiresAt ?? null };
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(memory));
    } catch {
      // storage unavailable: the session just won't survive a refresh
    }
  },
  clear(): void {
    memory = null;
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // storage unavailable: nothing to clear
    }
  },
};
