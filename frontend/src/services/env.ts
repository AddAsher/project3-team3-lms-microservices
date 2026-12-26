import { readRuntimeConfig, resolveApiBaseUrl } from './runtimeConfig';

// The ONLY file allowed to read import.meta.env.
// Jest cannot parse import.meta, so tests map this module to src/__mocks__/envMock.ts.
//
// Vite bakes these in at build time (restart `npm run dev` after changing a .env file; the web
// image takes them as build args). Each value is written as a plain comparison on purpose: the
// bundler folds it to true/false, so a module whose mock is off drops its mock code and data.

/**
 * The gateway, without /api/v1 (apiClient adds it). Read at runtime first (/config.js, written by the
 * web container from LMS_API_BASE_URL: one image for every environment), else the build-time
 * VITE_API_BASE_URL (`npm run dev`), else http://localhost:8080. See services/runtimeConfig.ts.
 */
export const API_BASE_URL: string = resolveApiBaseUrl(
  readRuntimeConfig(),
  import.meta.env.VITE_API_BASE_URL,
);
export const IS_DEV: boolean = import.meta.env.DEV;

/*
 * Mock switch per module (docs/FRONTEND.md). true = that module's pages use in-memory or
 * browser-storage data; false = the real API through the gateway. Only the exact strings 'true'
 * and 'false' count. VITE_USE_MOCK_API=true (the P2 switch) turns every module's mock on, and so
 * does Vite's test mode (`vite --mode test`, used by the Cypress mock run).
 * Defaults: every module (identity, course, content, enrolment-assessment, review, notification
 * and the knowledge assistant) uses the live API unless its mock switch is explicitly turned on.
 */
const MOCK_ALL: boolean =
  import.meta.env.VITE_USE_MOCK_API === 'true' || import.meta.env.MODE === 'test';

export const MOCK_IDENTITY: boolean = MOCK_ALL || import.meta.env.VITE_MOCK_IDENTITY === 'true';
export const MOCK_COURSE: boolean = MOCK_ALL || import.meta.env.VITE_MOCK_COURSE === 'true';
export const MOCK_CONTENT: boolean = MOCK_ALL || import.meta.env.VITE_MOCK_CONTENT === 'true';
export const MOCK_ENROLMENT: boolean = MOCK_ALL || import.meta.env.VITE_MOCK_ENROLMENT === 'true';
export const MOCK_REVIEW: boolean = MOCK_ALL || import.meta.env.VITE_MOCK_REVIEW === 'true';
export const MOCK_NOTIFICATION: boolean =
  MOCK_ALL || import.meta.env.VITE_MOCK_NOTIFICATION === 'true';
export const MOCK_ASSISTANT: boolean = MOCK_ALL || import.meta.env.VITE_MOCK_ASSISTANT === 'true';

/** Simulated network delay for the mock services (0 in Jest via envMock). */
export const MOCK_LATENCY_MS = 250;
