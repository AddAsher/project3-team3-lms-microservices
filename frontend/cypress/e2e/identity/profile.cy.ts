/// <reference types="cypress" />
// P2-FE-012: profile errors. A wrong current password is a 400 shown on the field, not a 401
// logout. Changes nothing (and the wrong password is a different check from a failed login, so
// it never counts towards a lockout), so it is re-runnable against the real stack.

describe('Profile', () => {
  it('a wrong current password is shown on that field and the user stays logged in', () => {
    cy.loginAs('learner2@lms.test');
    cy.get('nav[aria-label="Main"]').contains('a', 'Profile').click();
    cy.contains('h1', 'My profile').should('be.visible');

    cy.get('form[aria-label="Change password"]').within(() => {
      cy.get('input[name="currentPassword"]').type('NotMyPassword1');
      cy.get('input[name="newPassword"]').type('NewPassword456');
      cy.get('input[name="confirmPassword"]').type('NewPassword456');
      cy.contains('button', 'Change password').click();
      cy.contains('Current password is incorrect').should('be.visible');
      cy.get('input[name="currentPassword"]').should('have.attr', 'aria-invalid', 'true');
    });

    cy.location('pathname').should('eq', '/profile');
    cy.contains('Your session expired').should('not.exist');
    cy.window().its('sessionStorage').invoke('getItem', 'lms.refresh').should('not.be.null');
  });
});
