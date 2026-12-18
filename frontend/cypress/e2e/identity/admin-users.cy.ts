/// <reference types="cypress" />
// P2-FE-003 / RBAC: admin user management; learners are denied.
// Re-runnable against the real backend: totals aren't hard-coded (registrations add users) and
// every role/status change is undone, in the test and again in after() if a test failed midway.
import { API_MODE, API_URL } from '../../support/commands';

const TRAINER5 = { id: 7, name: 'Liam Walsh', email: 'trainer5@lms.test' };
const LEARNER18 = { id: 25, name: 'Jonas Berg', email: 'learner18@lms.test' };

const openUsersPage = () => {
  cy.loginAs('admin1@lms.test');
  cy.get('nav[aria-label="Main"]').contains('a', 'Users').click();
  cy.location('pathname').should('eq', '/admin/users');
};

const searchFor = (term: string) => {
  cy.get('input[type="search"]').clear().type(term);
  // Wait for this search's result (not the previous one's "1 of 1").
  cy.get('table tbody tr').should('have.length', 1).and('contain', term);
  cy.contains('Showing 1–1 of 1').should('be.visible');
};

describe('Admin user management', () => {
  after(() => {
    if (!API_MODE) return; // the mock resets on every page load
    cy.apiToken('admin1@lms.test').then((token) => {
      const headers = { Authorization: `Bearer ${token}` };
      cy.request({
        method: 'PUT',
        url: `${API_URL}/users/${TRAINER5.id}/role`,
        headers,
        body: { role: 'TRAINER' },
      });
      cy.request({ method: 'PUT', url: `${API_URL}/users/${LEARNER18.id}/activate`, headers });
    });
  });

  it('an admin sees the user table, pages to page 2 and searches', () => {
    openUsersPage();
    cy.contains('h1', 'User administration').should('be.visible');
    cy.get('table tbody tr').should('have.length', 10);
    cy.contains(/Showing 1–10 of \d+/).should('be.visible');

    cy.contains('button', 'Next').click();
    cy.contains(/Showing 11–20 of \d+/).should('be.visible');
    cy.get('table tbody').should('contain', 'learner4@lms.test');

    cy.get('input[type="search"]').type('trainer');
    cy.contains('Showing 1–5 of 5').should('be.visible');
    cy.get('table tbody tr').should('have.length', 5).and('contain', 'trainer1@lms.test');
  });

  it('an admin changes a role and back, and deactivates and reactivates a user', () => {
    openUsersPage();

    searchFor(TRAINER5.email);
    cy.get(`select[aria-label="Role for ${TRAINER5.name}"]`).select('LEARNER');
    cy.contains('[role="alert"]', `${TRAINER5.name} is now LEARNER.`).should('be.visible');
    cy.get(`select[aria-label="Role for ${TRAINER5.name}"]`).select('TRAINER');
    cy.contains('[role="alert"]', `${TRAINER5.name} is now TRAINER.`).should('be.visible');

    searchFor(LEARNER18.email);
    cy.contains('button', 'Deactivate').click();
    cy.get('[role="dialog"]').contains('button', 'Deactivate').click();
    cy.contains('[role="alert"]', `${LEARNER18.name} was deactivated.`).should('be.visible');
    cy.get('table tbody tr').should('contain', 'Inactive');

    cy.contains('button', 'Activate').click();
    cy.get('[role="dialog"]').contains('button', 'Activate').click();
    cy.contains('[role="alert"]', `${LEARNER18.name} was activated.`).should('be.visible');
    cy.get('table tbody tr').should('contain', 'Active');
  });

  it('a learner opening /admin/users is sent to /unauthorized', () => {
    cy.loginAs('learner1@lms.test');
    cy.visit('/admin/users');
    cy.location('pathname').should('eq', '/unauthorized');
    cy.contains('h1', 'Access denied').should('be.visible');
    cy.contains('Your role (LEARNER)').should('be.visible');
  });
});
