import { tokenStorage } from './tokenStorage';

const SESSION_KEY = 'lms.session';

/** Simulates a page refresh: memory is gone, sessionStorage remains. */
function reloadModule(): typeof tokenStorage {
  let fresh!: typeof tokenStorage;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- fresh module instance
    fresh = require('./tokenStorage').tokenStorage;
  });
  return fresh;
}

describe('tokenStorage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    tokenStorage.clear();
    sessionStorage.clear();
    localStorage.clear();
  });

  test('returns null when no token is stored', () => {
    expect(tokenStorage.get()).toBeNull();
    expect(tokenStorage.getExpiresAt()).toBeNull();
  });

  test('sets, gets and clears a token with its expiry', () => {
    const expiresAt = Date.now() + 60_000;
    tokenStorage.set('abc', expiresAt);
    expect(tokenStorage.get()).toBe('abc');
    expect(tokenStorage.getExpiresAt()).toBe(expiresAt);
    tokenStorage.clear();
    expect(tokenStorage.get()).toBeNull();
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  test('mirrors to sessionStorage, never localStorage', () => {
    tokenStorage.set('abc', 123_000_000_000_000);
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)!)).toEqual({
      token: 'abc',
      expiresAt: 123_000_000_000_000,
    });
    expect(localStorage.length).toBe(0);
  });

  test('survives a refresh in the same tab (restored from sessionStorage)', () => {
    tokenStorage.set('abc', Date.now() + 60_000);
    expect(reloadModule().get()).toBe('abc');
  });

  test('a token without an expiry never expires', () => {
    tokenStorage.set('abc');
    expect(tokenStorage.getExpiresAt()).toBeNull();
    expect(reloadModule().get()).toBe('abc');
  });

  test('treats an expired token as absent and removes it', () => {
    jest.useFakeTimers({ now: 1_000_000 });
    tokenStorage.set('abc', 1_000_000 + 5_000);
    expect(tokenStorage.get()).toBe('abc');
    jest.advanceTimersByTime(5_000);
    expect(tokenStorage.get()).toBeNull();
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  test.each(['not json', '{"token":42}', '{"token":"a","expiresAt":"soon"}', 'null'])(
    'ignores a corrupt stored session %j',
    (raw) => {
      sessionStorage.setItem(SESSION_KEY, raw);
      expect(reloadModule().get()).toBeNull();
    },
  );

  test('clears the old M0 localStorage keys (lms.token, lms.mockRole)', () => {
    localStorage.setItem('lms.token', 'old');
    localStorage.setItem('lms.mockRole', 'ADMIN');
    localStorage.setItem('unrelated', 'keep');
    expect(reloadModule().get()).toBeNull();
    expect(localStorage.getItem('lms.token')).toBeNull();
    expect(localStorage.getItem('lms.mockRole')).toBeNull();
    expect(localStorage.getItem('unrelated')).toBe('keep');
  });

  test('never throws when web storage is unavailable', () => {
    const fail = () => {
      throw new Error('denied');
    };
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(fail);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(fail);

    const fresh = reloadModule();
    expect(fresh.get()).toBeNull();
    expect(() => fresh.set('abc')).not.toThrow();
    expect(fresh.get()).toBe('abc'); // still works in memory for this page
    expect(() => fresh.clear()).not.toThrow();
    expect(fresh.get()).toBeNull();
  });
});
