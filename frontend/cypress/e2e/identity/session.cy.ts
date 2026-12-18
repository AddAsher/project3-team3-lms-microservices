/// <reference types="cypress" />
// P2-FE-002: protected routes, return-to-page after login, logout.

describe('Session and protected routes', () => {
  it('a logged-out user opening /profile logs in and is returned to /profile', () => {
    cy.visit('/profile');
    cy.location('pathname').should('eq', '/login');
    cy.submitLogin('trainer1@lms.test');
    cy.location('pathname').should('eq', '/profile');
    cy.contains('h1', 'My profile').should('be.visible');
    cy.contains('trainer1@lms.test').should('be.visible');
  });

  it('the session survives a refresh in the same tab', () => {
    cy.loginAs('learner1@lms.test');
    cy.reload();
    cy.contains('h1', 'Welcome back, Elena').should('be.visible');
  });

  it('a refresh token the server refuses ends the session with "Your session expired"', () => {
    cy.loginAs('learner1@lms.test');
    // Replace the stored refresh token with one the server doesn't know, then reload: restoring
    // the session calls POST /auth/refresh, gets 401 INVALID_REFRESH_TOKEN and signs out.
    cy.window().then((win) =>
      win.sessionStorage.setItem(
        'lms.refresh',
        JSON.stringify({
          refreshToken: 'not-a-valid-refresh-token',
          refreshExpiresAt: Date.now() + 10 * 60 * 1000,
        }),
      ),
    );
    cy.reload();
    cy.location('pathname').should('eq', '/login');
    cy.contains('Your session expired. Please sign in again.').should('be.visible');
    cy.window().its('sessionStorage').invoke('getItem', 'lms.refresh').should('be.null');
  });

  it('only the refresh token is kept in sessionStorage, nothing in localStorage', () => {
    cy.loginAs('learner1@lms.test');
    cy.window().then((win) => {
      expect(Object.keys(win.sessionStorage)).to.deep.equal(['lms.refresh']);
      expect(win.sessionStorage.getItem('lms.refresh')).not.to.match(/"accessToken"/);
      expect(win.localStorage.length).to.equal(0);
    });
  });

  it('after a trainer logs out, a learner who logs in lands on the dashboard, not /unauthorized', () => {
    // /dashboard is for ADMIN and TRAINER only: a logout there must not be remembered.
    cy.loginAs('trainer1@lms.test');
    cy.visit('/dashboard');
    cy.location('pathname').should('eq', '/dashboard');

    cy.get('button[aria-label="User menu"]').click();
    cy.contains('button', 'Logout').click();
    cy.location('pathname').should('eq', '/login');

    cy.submitLogin('learner1@lms.test');
    cy.location('pathname').should('eq', '/');
    cy.contains('h1', 'Welcome back, Elena').should('be.visible');
    cy.contains("doesn't have access").should('not.exist');
  });

  it('logout goes to /login and the back button does not reveal protected content', () => {
    cy.loginAs('admin1@lms.test');
    cy.get('nav[aria-label="Main"]').contains('a', 'Profile').click();
    cy.contains('h1', 'My profile').should('be.visible');

    cy.get('button[aria-label="User menu"]').click();
    cy.contains('button', 'Logout').click();
    cy.location('pathname').should('eq', '/login');

    cy.go('back');
    cy.location('pathname').should('eq', '/login');
    cy.contains('h1', 'Sign in').should('be.visible');
    cy.contains('h1', 'Welcome back').should('not.exist'); // the dashboard heading
    cy.contains('My profile').should('not.exist');
    cy.window().its('sessionStorage').invoke('getItem', 'lms.refresh').should('be.null');
  });
});
