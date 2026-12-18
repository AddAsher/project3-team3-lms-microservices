// The ONLY file allowed to read import.meta.env.
// Jest cannot parse import.meta, so tests map this module to src/__mocks__/envMock.ts.
export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL;
export const IS_DEV: boolean = import.meta.env.DEV;
/**
 * true = identityService uses the in-memory mock (no backend needed); false = real /api/v1 calls.
 * Only the exact string 'true' turns it on. Vite reads .env files at startup: restart `npm run dev`
 * after changing VITE_USE_MOCK_API.
 */
export const USE_MOCK_API: boolean = import.meta.env.VITE_USE_MOCK_API === 'true';
/** Simulated network delay for the mock services (0 in Jest via envMock). */
export const MOCK_LATENCY_MS = 250;
