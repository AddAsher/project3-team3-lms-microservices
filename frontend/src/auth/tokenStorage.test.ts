// P3 token storage: access token in memory only, refresh token mirrored to sessionStorage,
// never localStorage (ASSUMPTIONS D-24).
const session = (overrides = {}) => ({
  accessToken: 'access-1',
  expiresAt: Date.now() + 15 * 60_000,
  refreshToken: 'refresh-1',
  refreshExpiresAt: Date.now() + 7 * 24 * 3_600_000,
  ...overrides,
});

/** A fresh copy of the module, as after a page reload (memory empty, sessionStorage kept). */
function reload() {
  let fresh!: typeof import('./tokenStorage');
  jest.isolateModules(() => {
    fresh = jest.requireActual('./tokenStorage');
  });
  return fresh.tokenStorage;
}

describe('tokenStorage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
  });

  test('starts empty', () => {
    const storage = reload();
    expect(storage.getAccessToken()).toBeNull();
    expect(storage.getAccessExpiresAt()).toBeNull();
    expect(storage.getRefreshToken()).toBeNull();
  });

  test('keeps the access token in memory only and the refresh token in sessionStorage', () => {
    const storage = reload();
    storage.setSession(session());
    expect(storage.getAccessToken()).toBe('access-1');
    expect(storage.getRefreshToken()).toBe('refresh-1');

    const stored = JSON.stringify({ ...sessionStorage });
    expect(stored).toContain('refresh-1');
    expect(stored).not.toContain('access-1');
    expect(localStorage.length).toBe(0);
  });

  test('after a reload only the refresh token is left', () => {
    reload().setSession(session());
    const afterReload = reload();
    expect(afterReload.getAccessToken()).toBeNull();
    expect(afterReload.getRefreshToken()).toBe('refresh-1');
  });

  test('an expired access token is still returned (the gateway answers INVALID_TOKEN)', () => {
    const storage = reload();
    storage.setSession(session({ expiresAt: Date.now() - 1 }));
    expect(storage.getAccessToken()).toBe('access-1');
  });

  test('an expired refresh token counts as signed out and is removed', () => {
    reload().setSession(session({ refreshExpiresAt: Date.now() - 1 }));
    const storage = reload();
    expect(storage.getRefreshToken()).toBeNull();
    expect(sessionStorage.getItem('lms.refresh')).toBeNull();
  });

  test('clear forgets both tokens', () => {
    const storage = reload();
    storage.setSession(session());
    storage.clear();
    expect(storage.getAccessToken()).toBeNull();
    expect(storage.getRefreshToken()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  test('removes the P2 keys (an access token in sessionStorage, M0 keys in localStorage)', () => {
    sessionStorage.setItem('lms.session', JSON.stringify({ token: 'p2-token', expiresAt: null }));
    localStorage.setItem('lms.token', 'old');
    localStorage.setItem('lms.mockRole', 'ADMIN');
    expect(reload().getRefreshToken()).toBeNull();
    expect(sessionStorage.getItem('lms.session')).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  test.each(['not json', JSON.stringify({ refreshToken: 7 }), JSON.stringify(null)])(
    'a corrupt stored value (%s) counts as signed out',
    (value) => {
      sessionStorage.setItem('lms.refresh', value);
      expect(reload().getRefreshToken()).toBeNull();
    },
  );

  test('never throws when storage is unavailable', () => {
    const storage = reload();
    const fail = () => {
      throw new Error('denied');
    };
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(fail);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(fail);

    expect(storage.getRefreshToken()).toBeNull();
    expect(() => storage.setSession(session())).not.toThrow();
    expect(storage.getAccessToken()).toBe('access-1');
    expect(() => storage.clear()).not.toThrow();
  });
});
