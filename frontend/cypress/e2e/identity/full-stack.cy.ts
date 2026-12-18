/// <reference types="cypress" />
// "Frontend and backend operate together" on P3: React → API gateway → identity-service and back.
// Runs only with `npm run test:e2e:api` (the P3 stack on :8080); skipped in the mock run.
// Never changes a seed user: role changes and lockouts use throwaway users registered here.
import { API_MODE, API_URL, runId } from '../../support/commands';

const describeApi = API_MODE ? describe : describe.skip;
const JWT = /^[\w-]+\.[\w-]+\.[\w-]+$/;

/** Registers a throwaway learner through the API and yields its id and email. */
const registerThrowaway = (label: string) => {
  const email = `${label}.${runId()}@lms.test`;
  return cy
    .request({
      method: 'POST',
      url: `${API_URL}/auth/register`,
      body: { firstName: 'Throw', lastName: 'Away', email, password: 'Secret123' },
    })
    .then((response) => {
      expect(response.status).to.eq(201);
      return { id: response.body.id as string, email };
    });
};

/**
 * Waits until the gateway answers TOKEN_REVOKED for a token issued before a role or status change. The
 * gateway learns about the change from identity's event on Kafka, usually within a second or two; like
 * gateway-security.ps1, give it up to 10 s instead of a fixed pause.
 */
function waitUntilRevoked(token: string, triesLeft = 20): void {
  cy.request({
    url: `${API_URL}/users/me`,
    headers: { Authorization: `Bearer ${token}` },
    failOnStatusCode: false,
    log: false,
  }).then((response) => {
    if (response.status === 401 && response.body.code === 'TOKEN_REVOKED') return;
    if (triesLeft <= 1) {
      throw new Error(`The gateway did not revoke the token within 10 s (HTTP ${response.status})`);
    }
    cy.wait(500, { log: false });
    waitUntilRevoked(token, triesLeft - 1);
  });
}

describeApi('Full stack: React → gateway → identity-service and back', () => {
  it('admin logs in through the UI and the Users page loads from the API', () => {
    // Spies only (no stubbing): the requests really go through the gateway.
    cy.intercept('POST', '**/api/v1/auth/login').as('login');
    // The Users page asks for 10 rows; the admin dashboard's user counts ask for size=1 first.
    cy.intercept({ method: 'GET', pathname: '/api/v1/admin/users', query: { size: '10' } }).as(
      'usersPage',
    );

    cy.visit('/login');
    cy.submitLogin('admin1@lms.test');
    cy.wait('@login').then(({ request, response }) => {
      expect(request.url).to.eq(`${API_URL}/auth/login`);
      expect(response?.statusCode).to.eq(200);
      expect(response?.body.user).to.include({ email: 'admin1@lms.test' });
      expect(response?.body.user.roles).to.include('ADMIN');
      // A real signed JWT, not the mock's "mock.<id>.<seq>.<exp>", plus an opaque refresh token.
      expect(response?.body.accessToken).to.match(JWT);
      expect(response?.body.refreshToken).to.be.a('string');
    });

    cy.location('pathname').should('eq', '/');
    cy.contains('h1', 'Welcome back, Priya').should('be.visible');
    cy.window().then((win) => {
      // Only the refresh token is stored; the access token stays in memory.
      expect(Object.keys(win.sessionStorage)).to.deep.equal(['lms.refresh']);
      expect(win.localStorage.length).to.equal(0);
    });

    cy.get('nav[aria-label="Main"]').contains('a', 'Users').click();
    cy.wait('@usersPage').then(({ request, response }) => {
      expect(request.headers.authorization).to.match(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
      expect(request.url).to.contain('page=0').and.contain('size=10');
      expect(response?.statusCode).to.eq(200);
      cy.contains(`Showing 1–10 of ${response?.body.totalElements}`).should('be.visible');
    });
    cy.get('table tbody').should('contain', 'admin1@lms.test');
  });

  it('a learner is sent to /unauthorized in the UI, and the gateway itself answers 403', () => {
    cy.loginAs('learner1@lms.test');
    cy.visit('/admin/users');
    cy.location('pathname').should('eq', '/unauthorized');

    // Hiding the page is only UX: the API refuses on its own.
    cy.apiToken('learner1@lms.test').then((token) =>
      cy
        .request({
          url: `${API_URL}/admin/users?page=0&size=10`,
          headers: { Authorization: `Bearer ${token}` },
          failOnStatusCode: false,
        })
        .then((response) => {
          expect(response.status).to.eq(403);
          expect(response.body.code).to.eq('FORBIDDEN');
        }),
    );
  });

  it('TOKEN_REVOKED: after an admin changes the roles, the next action signs the user out', () => {
    registerThrowaway('revoked').then(({ id, email }) => {
      cy.loginAs(email, 'Secret123');
      cy.get('nav[aria-label="Main"]').contains('a', 'Profile').click();
      cy.contains('h1', 'My profile').should('be.visible');
      // A second token of the same user, issued before the change like the page's: when the gateway
      // refuses it, it refuses the page's too.
      cy.apiToken(email, 'Secret123').as('userToken');
      // The gateway compares whole seconds: a token issued in the same second as the change, or later,
      // stays valid (D-17). Let the second pass, as a real user's sign-in and an admin's change would.
      cy.wait(1100);

      cy.apiToken('admin1@lms.test').then((token) =>
        cy
          .request({
            method: 'PATCH',
            url: `${API_URL}/admin/users/${id}/roles`,
            headers: { Authorization: `Bearer ${token}` },
            body: { roles: ['LEARNER', 'TRAINER'] },
          })
          .its('body.roles')
          .should('have.members', ['LEARNER', 'TRAINER']),
      );
      cy.get<string>('@userToken').then((token) => waitUntilRevoked(token));

      cy.intercept('PATCH', '**/api/v1/users/me').as('saveName');
      cy.get('form[aria-label="Edit name"]').within(() => {
        cy.get('input[name="firstName"]').clear().type('Revoked');
        cy.contains('button', 'Save name').click();
      });
      cy.wait('@saveName').its('response.body.code').should('eq', 'TOKEN_REVOKED');
      cy.location('pathname').should('eq', '/login');
      cy.contains('[role="alert"]', 'Your access was changed. Please sign in again.').should(
        'be.visible',
      );

      // Signing in again returns to the page the user was on, with the new roles.
      cy.submitLogin(email, 'Secret123');
      cy.location('pathname').should('eq', '/profile');
      cy.contains('h1', 'My profile').should('be.visible');
      cy.get('nav[aria-label="Main"]').contains('a', 'Manage Courses').should('be.visible');
    });
  });

  it('423 ACCOUNT_LOCKED: the sixth try says when to try again', () => {
    registerThrowaway('locked').then(({ email }) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        cy.request({
          method: 'POST',
          url: `${API_URL}/auth/login`,
          body: { email, password: 'WrongPass1' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 401);
      }
      cy.visit('/login');
      cy.submitLogin(email, 'Secret123');
      cy.contains('[role="alert"]', /Too many attempts, try again in \d+ minutes?\./).should(
        'be.visible',
      );
    });
  });

  it('401: no token and a garbage token get 401 from the gateway with the shared error body', () => {
    cy.request({ url: `${API_URL}/users/me`, failOnStatusCode: false }).then((response) => {
      expect(response.status).to.eq(401);
      expect(response.body.code).to.eq('UNAUTHORIZED');
    });

    cy.request({
      url: `${API_URL}/users/me`,
      headers: { Authorization: 'Bearer garbage.token.value' },
      failOnStatusCode: false,
    }).then((response) => {
      expect(response.status).to.eq(401);
      expect(response.body).to.include({ status: 401, code: 'INVALID_TOKEN' });
      expect(response.body.traceId).to.be.a('string');
      expect(response.headers['x-rejected-by']).to.eq('api-gateway');
    });
  });
});
