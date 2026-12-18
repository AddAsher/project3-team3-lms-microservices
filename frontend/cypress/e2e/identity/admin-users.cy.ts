/// <reference types="cypress" />
// Admin user management (P2-FE-003 / RBAC, P3 roles array); learners are denied.
// Never changes a seed user: the role and status changes are made on a throwaway learner registered
// at the start (a new email every run), so the spec is re-runnable against the real stack. In mock
// mode the in-memory store resets on every page load, so the test moves between pages with in-app
// navigation only (no cy.visit) after registering.
import { runId } from '../../support/commands';

const searchFor = (term: string) => {
  cy.get('input[type="search"]').clear().type(term);
  // Wait for this search's result (not the previous one's "1 of 1").
  cy.get('table tbody tr').should('have.length', 1).and('contain', term);
  cy.contains('Showing 1–1 of 1').should('be.visible');
};

const logout = () => {
  cy.get('button[aria-label="User menu"]').click();
  cy.contains('button', 'Logout').click();
  cy.location('pathname').should('eq', '/login');
};

describe('Admin user management', () => {
  it('an admin sees the user table, pages to page 2 and searches', () => {
    cy.loginAs('admin1@lms.test');
    cy.get('nav[aria-label="Main"]').contains('a', 'Users').click();
    cy.contains('h1', 'User administration').should('be.visible');
    cy.get('table tbody tr').should('have.length', 10);
    cy.contains(/Showing 1–10 of \d+/).should('be.visible');

    cy.contains('button', 'Next').click();
    cy.contains(/Showing 11–20 of \d+/).should('be.visible');

    cy.get('input[type="search"]').type('trainer');
    cy.contains(/Showing 1–\d+ of \d+/).should('be.visible');
    cy.get('table tbody').should('contain', 'trainer1@lms.test');
  });

  it('an admin gives a throwaway user a second role, deactivates and reactivates them', () => {
    const email = `throwaway.${runId()}@lms.test`;
    const name = 'Throw Away';
    cy.visit('/register');
    cy.get('input[name="firstName"]').type('Throw');
    cy.get('input[name="lastName"]').type('Away');
    cy.get('input[name="email"]').type(email);
    cy.get('input[name="password"]').type('Secret123');
    cy.get('input[name="confirmPassword"]').type('Secret123');
    cy.contains('button', 'Create account').click();
    cy.contains('h1', 'Welcome back, Throw').should('be.visible');
    logout();

    cy.submitLogin('admin1@lms.test');
    cy.contains('h1', 'Welcome back').should('be.visible');
    cy.get('nav[aria-label="Main"]').contains('a', 'Users').click();
    searchFor(email);

    cy.get(`button[aria-label="Edit roles for ${name}"]`).click();
    cy.get(`fieldset[aria-labelledby]`).within(() => {
      cy.contains('label', 'TRAINER').find('input').check();
      cy.contains('button', 'Save roles').click();
    });
    cy.contains('[role="alert"]', `${name}'s roles are now TRAINER, LEARNER.`).should('be.visible');
    cy.get('table tbody tr').should('contain', 'TRAINER').and('contain', 'LEARNER');

    cy.contains('button', 'Deactivate').click();
    cy.get('[role="dialog"]').contains('button', 'Deactivate').click();
    cy.contains('[role="alert"]', `${name} was deactivated.`).should('be.visible');
    cy.get('table tbody tr').should('contain', 'Inactive');

    cy.contains('button', 'Activate').click();
    cy.get('[role="dialog"]').contains('button', 'Activate').click();
    cy.contains('[role="alert"]', `${name} was activated.`).should('be.visible');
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
