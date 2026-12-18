/// <reference types="cypress" />
// P2-REL-001 "frontend and backend operate together": React → Spring Boot → H2 → back.
// Runs only with `npm run test:e2e:api` (real backend on :8080); skipped in the mock run.
import { API_MODE, API_URL } from '../../support/commands';

const describeApi = API_MODE ? describe : describe.skip;

/** totalElements for GET /users with the given filters, straight from the backend. */
const countUsers = (token: string, query: string) =>
  cy
    .request({
      url: `${API_URL}/users?page=0&size=1${query}`,
      headers: { Authorization: `Bearer ${token}` },
    })
    .its('body.totalElements');

const statValue = (label: string) => cy.contains('p', label).next('p');

describeApi('Full stack: React → Spring Boot → database and back', () => {
  it('admin logs in through the UI, sees real counts, and the Users page loads from the API', () => {
    // What the database says, asked directly (the UI must show the same numbers).
    cy.apiToken('admin1@lms.test').then((token) => {
      countUsers(token, '').as('total');
      countUsers(token, '&active=true').as('active');
      countUsers(token, '&role=TRAINER').as('trainers');
      countUsers(token, '&role=LEARNER').as('learners');
    });

    // Spies only (no stubbing): the requests really go to Spring Boot.
    cy.intercept('POST', '**/api/v1/auth/login').as('login');
    cy.intercept({ method: 'GET', pathname: '/api/v1/users', query: { size: '10' } }).as(
      'usersPage',
    );

    cy.visit('/login');
    cy.submitLogin('admin1@lms.test');
    cy.wait('@login').then(({ request, response }) => {
      expect(request.url).to.eq(`${API_URL}/auth/login`);
      expect(response?.statusCode).to.eq(200);
      expect(response?.body.user).to.include({ id: 1, email: 'admin1@lms.test', role: 'ADMIN' });
      // A real signed JWT (header.payload.signature), not the mock's "mock.<id>.<exp>".
      expect(response?.body.token).to.match(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    });

    cy.location('pathname').should('eq', '/');
    cy.contains('h1', 'Welcome back, Priya').should('be.visible');
    cy.contains('Mock API').should('not.exist');
    cy.get('@total').then((total) => statValue('Total users').should('have.text', String(total)));
    cy.get('@active').then((active) =>
      statValue('Active users').should('have.text', String(active)),
    );
    cy.get('@trainers').then((n) => statValue('Trainers').should('have.text', String(n)));
    cy.get('@learners').then((n) => statValue('Learners').should('have.text', String(n)));

    cy.get('nav[aria-label="Main"]').contains('a', 'Users').click();
    cy.wait('@usersPage').then(({ request, response }) => {
      expect(request.headers.authorization).to.match(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
      expect(request.url).to.contain('page=0').and.contain('size=10');
      expect(response?.statusCode).to.eq(200);
      expect(response?.body.content).to.have.length(10);
      cy.contains(`Showing 1–10 of ${response?.body.totalElements}`).should('be.visible');
    });
    cy.get('table tbody').should('contain', 'admin1@lms.test');
  });

  it('a learner is sent to /unauthorized in the UI, and the API itself answers 403', () => {
    cy.loginAs('learner1@lms.test');
    cy.visit('/admin/users');
    cy.location('pathname').should('eq', '/unauthorized');

    // The frontend hiding the page is only UX: the backend refuses on its own.
    cy.apiToken('learner1@lms.test').then((token) =>
      cy
        .request({
          url: `${API_URL}/users?page=0&size=10`,
          headers: { Authorization: `Bearer ${token}` },
          failOnStatusCode: false,
        })
        .then((response) => {
          expect(response.status).to.eq(403);
          expect(response.body.code).to.eq('FORBIDDEN');
        }),
    );
  });

  it('ROLE_CHANGED: after an admin changes the role, the old session ends and a new login applies it', () => {
    // learner16 (id 23) is used by no other spec. Reset first, so a failed earlier run can't leak.
    const email = 'learner16@lms.test';
    const setRole = (role: 'LEARNER' | 'TRAINER') =>
      cy.apiToken('admin1@lms.test').then((token) =>
        cy
          .request({
            method: 'PUT',
            url: `${API_URL}/users/23/role`,
            headers: { Authorization: `Bearer ${token}` },
            body: { role },
          })
          .its('body.role')
          .should('eq', role),
      );
    setRole('LEARNER');

    cy.loginAs(email);
    setRole('TRAINER');

    cy.intercept('GET', '**/api/v1/users/me').as('me');
    cy.visit('/profile');
    cy.wait('@me').then(({ response }) => {
      expect(response?.statusCode).to.eq(401);
      expect(response?.body).to.include({
        code: 'ROLE_CHANGED',
        message: 'Your role was changed. Please log in again.',
      });
    });
    cy.location('pathname').should('eq', '/login');
    cy.contains('[role="alert"]', 'Your role was changed. Please log in again.').should(
      'be.visible',
    );

    cy.submitLogin(email);
    cy.location('pathname').should('not.eq', '/login');
    cy.visit('/profile');
    cy.contains('TRAINER').should('be.visible');

    setRole('LEARNER');
  });

  it('401 vs 403: no token and a garbage token get 401 with the shared error body', () => {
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
      expect(response.body).to.include({
        status: 401,
        code: 'INVALID_TOKEN',
        path: '/api/v1/users/me',
      });
      expect(response.body.traceId).to.be.a('string');
      expect(response.headers['x-correlation-id']).to.eq(response.body.traceId);
    });
  });
});
