/// <reference types="cypress" />
// P2-FE-001 / P2-FE-011: Login → Dashboard, generic 401, inactive 403.

describe('Login', () => {
  it('a learner with valid credentials lands on the dashboard', () => {
    cy.visit('/login');
    cy.submitLogin('learner1@lms.test');
    cy.location('pathname').should('eq', '/');
    cy.contains('h1', 'Welcome back, Elena').should('be.visible');
    cy.get('nav[aria-label="Main"]').should('contain', 'Enrollments').and('not.contain', 'Users');
  });

  it('a wrong password shows the generic error and stays on /login', () => {
    cy.visit('/login');
    cy.submitLogin('learner1@lms.test', 'WrongPass1');
    cy.get('[role="alert"]').should('have.text', 'Invalid email or password');
    cy.location('pathname').should('eq', '/login');
  });

  it('an unknown email shows exactly the same generic error', () => {
    cy.visit('/login');
    cy.submitLogin('nobody@lms.test');
    cy.get('[role="alert"]').should('have.text', 'Invalid email or password');
  });

  it('an inactive account is told it is inactive', () => {
    cy.visit('/login');
    cy.submitLogin('learner19@lms.test');
    cy.get('[role="alert"]').should('contain', 'inactive');
    cy.location('pathname').should('eq', '/login');
  });
});
