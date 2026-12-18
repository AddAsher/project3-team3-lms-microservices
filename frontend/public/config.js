// Runtime config for `npm run dev` and `vite preview`: sets nothing, so the app uses VITE_API_BASE_URL.
// The web container serves its own /config.js instead, written at start from LMS_API_BASE_URL
// (nginx/40-lms-config.sh; src/services/runtimeConfig.ts).
window.__LMS_CONFIG__ = window.__LMS_CONFIG__ || {};
