// Loaded before every spec file.
import { API_MODE } from './commands';

// Each test starts logged out with a fresh in-memory mock store (cy.visit reloads the app).
beforeEach(() => {
  cy.clearAllSessionStorage();
  cy.clearAllLocalStorage();
});

// Against the real stack: empty the gateway's sign-in rate-limit buckets first (cypress.config.ts).
if (API_MODE) {
  beforeEach(() => {
    cy.task('resetRateLimits', null, { log: false });
  });
}
