/// <reference types="cypress" />
// Shared Cypress commands for the LMS E2E specs.

/** Password shared by every demo account (src/mocks/identity.ts and the backend's seed data). */
export const DEMO_PASSWORD = 'Password123!';

/**
 * True for `npm run test:e2e:api` (`--expose apiMode=true`): the app talks to the running P3 stack,
 * whose data survives between runs, so specs must use unique data and restore what they change.
 * False for `npm run test:e2e`: every module mocked in memory, reset on every page load.
 */
export const API_MODE = String(Cypress.expose('apiMode')) === 'true';

/** The API gateway, for setup/cleanup and direct 401/403 checks with cy.request. */
export const API_URL: string = Cypress.expose('apiUrl') ?? 'http://localhost:8080/api/v1';

/** A value that is new on every run (unique emails in api mode). */
export const runId = () => `${Date.now()}${Cypress._.random(100, 999)}`;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Cypress's documented way to type custom commands
  namespace Cypress {
    interface Chainable {
      /** Fills the login form on the current page and submits it. */
      submitLogin(email: string, password?: string): Chainable<void>;
      /** Visits /login and logs in through the real form. */
      loginAs(email: string, password?: string): Chainable<void>;
      /** Real stack only: logs in with POST /auth/login and yields the access token (never logged). */
      apiToken(email: string, password?: string): Chainable<string>;
    }
  }
}

Cypress.Commands.add('submitLogin', (email: string, password: string = DEMO_PASSWORD) => {
  cy.get('input[name="email"]').clear().type(email);
  cy.get('input[name="password"]').clear().type(password, { log: false });
  cy.contains('button', 'Sign in').click();
});

Cypress.Commands.add('loginAs', (email: string, password: string = DEMO_PASSWORD) => {
  cy.visit('/login');
  cy.submitLogin(email, password);
  cy.contains('h1', 'Welcome back').should('be.visible');
});

Cypress.Commands.add('apiToken', (email: string, password: string = DEMO_PASSWORD) =>
  cy
    .request({
      method: 'POST',
      url: `${API_URL}/auth/login`,
      body: { email, password },
      log: false,
    })
    .then((response) => response.body.accessToken as string),
);
