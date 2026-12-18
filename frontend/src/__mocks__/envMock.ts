// Jest stand-in for src/services/env.ts (see moduleNameMapper in jest.config.cjs).
export const API_BASE_URL = 'http://localhost:8080/api/v1';
export const IS_DEV = true;
/** true in Jest: tests use the in-memory identity mock unless a test overrides it. */
export const USE_MOCK_API = true;
export const MOCK_LATENCY_MS = 0;
