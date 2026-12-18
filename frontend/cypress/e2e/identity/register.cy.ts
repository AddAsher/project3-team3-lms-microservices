/// <reference types="cypress" />
// P2-FE-001: registration → login. Re-runnable against the real backend: a new email every run.
import { runId } from '../../support/commands';

describe('Registration', () => {
  it('registers a new learner, shows the success message and can log in', () => {
    const email = `robin.hale.${runId()}@lms.test`;
    cy.visit('/register');
    cy.get('input[name="firstName"]').type('Robin');
    cy.get('input[name="lastName"]').type('Hale');
    cy.get('input[name="email"]').type(email);
    cy.get('input[name="password"]').type('Secret123');
    cy.get('input[name="confirmPassword"]').type('Secret123');
    cy.contains('button', 'Create account').click();

    cy.location('pathname').should('eq', '/login');
    cy.contains('Account created — please log in.').should('be.visible');
    cy.get('input[name="email"]').should('have.value', email);

    cy.get('input[name="password"]').type('Secret123');
    cy.contains('button', 'Sign in').click();
    cy.contains('h1', 'Welcome back, Robin').should('be.visible');
  });

  it('shows inline validation and a 409 for an existing email', () => {
    cy.visit('/register');
    cy.contains('button', 'Create account').click();
    cy.contains('First name is required').should('be.visible');

    cy.get('input[name="firstName"]').type('Elena');
    cy.get('input[name="lastName"]').type('Novak');
    cy.get('input[name="email"]').type('learner1@lms.test');
    cy.get('input[name="password"]').type('Secret123');
    cy.get('input[name="confirmPassword"]').type('Secret123');
    cy.contains('button', 'Create account').click();
    cy.contains('An account with this email already exists').should('be.visible');
    cy.location('pathname').should('eq', '/register');
  });
});
