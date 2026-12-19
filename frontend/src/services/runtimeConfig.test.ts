import { DEFAULT_API_BASE_URL, readRuntimeConfig, resolveApiBaseUrl } from './runtimeConfig';

describe('resolveApiBaseUrl', () => {
  it('prefers the runtime config served by the web container (/config.js)', () => {
    expect(
      resolveApiBaseUrl({ apiBaseUrl: 'https://localhost:8443' }, 'http://localhost:8080'),
    ).toBe('https://localhost:8443');
  });

  it('falls back to the build-time VITE_API_BASE_URL when the runtime value is missing or empty', () => {
    expect(resolveApiBaseUrl(undefined, 'http://gateway.test:9000')).toBe(
      'http://gateway.test:9000',
    );
    expect(resolveApiBaseUrl({}, 'http://gateway.test:9000')).toBe('http://gateway.test:9000');
    expect(resolveApiBaseUrl({ apiBaseUrl: '  ' }, 'http://gateway.test:9000')).toBe(
      'http://gateway.test:9000',
    );
  });

  it('uses the gateway on localhost:8080 when neither is set', () => {
    expect(resolveApiBaseUrl(undefined, undefined)).toBe(DEFAULT_API_BASE_URL);
    expect(resolveApiBaseUrl(null, '')).toBe('http://localhost:8080');
  });

  it('ignores a runtime value that is not an http(s) URL', () => {
    expect(resolveApiBaseUrl({ apiBaseUrl: 'javascript:alert(1)' }, 'http://b.test')).toBe(
      'http://b.test',
    );
    expect(resolveApiBaseUrl({ apiBaseUrl: 42 }, 'http://b.test')).toBe('http://b.test');
    expect(resolveApiBaseUrl('https://a.test', 'http://b.test')).toBe('http://b.test');
  });

  it('drops trailing slashes and a trailing /api/v1 (the P2 setting)', () => {
    expect(resolveApiBaseUrl({ apiBaseUrl: 'https://localhost:8443/' }, undefined)).toBe(
      'https://localhost:8443',
    );
    expect(resolveApiBaseUrl(undefined, 'http://localhost:8080/api/v1/')).toBe(
      'http://localhost:8080',
    );
  });
});

describe('readRuntimeConfig', () => {
  afterEach(() => {
    delete (window as { __LMS_CONFIG__?: unknown }).__LMS_CONFIG__;
  });

  it('returns what /config.js put on window', () => {
    (window as { __LMS_CONFIG__?: unknown }).__LMS_CONFIG__ = { apiBaseUrl: 'https://x.test' };
    expect(readRuntimeConfig()).toEqual({ apiBaseUrl: 'https://x.test' });
  });

  it('returns undefined when /config.js did not run', () => {
    expect(readRuntimeConfig()).toBeUndefined();
  });
});
