// Loaded before every spec file.
import './commands';

// Each test starts logged out with a fresh in-memory mock store (cy.visit reloads the app).
beforeEach(() => {
  cy.clearAllSessionStorage();
  cy.clearAllLocalStorage();
});
