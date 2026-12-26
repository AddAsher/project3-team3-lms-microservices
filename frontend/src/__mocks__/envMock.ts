// Jest stand-in for src/services/env.ts (see moduleNameMapper in jest.config.cjs).
// Every module is mocked in Jest (like VITE_USE_MOCK_API=true); a test that needs the real API
// for a module mocks this file with that module's flag set to false.
export const API_BASE_URL = 'http://localhost:8080';
export const IS_DEV = true;
export const MOCK_IDENTITY = true;
export const MOCK_COURSE = true;
export const MOCK_CONTENT = true;
export const MOCK_ENROLMENT = true;
export const MOCK_REVIEW = true;
export const MOCK_NOTIFICATION = true;
export const MOCK_ASSISTANT = true;
export const MOCK_LATENCY_MS = 0;
