/// <reference types="cypress" />

// M3 — Learning Content & Delivery: end-to-end journeys in a real browser.
// Run with the dev server up (`npm run dev`), or `npm run test:e2e` to start it for you.
// Logs in with the shared `cy.loginAs` command (cypress/support/commands.ts).

const LEARNER = 'learner1@lms.test'; // Elena, id 8: enrolled in course 1
const TRAINER = 'trainer1@lms.test';

// The editor box for one module (its <section>), found by the module's title.
const moduleBox = (title: string) => cy.contains('h3', title).parent('section');

describe('M3 content', () => {
  it('a learner opens a course and reads a lesson', () => {
    cy.loginAs(LEARNER);
    cy.visit('/courses/1/learn');

    cy.contains('25% complete');
    cy.contains('h3', 'Java Basics');
    // Resumes where learner1 left off: Loops is in progress.
    cy.contains('h2', 'Loops');

    cy.contains('button', 'Classes').click();

    cy.contains('h2', 'Classes');
    cy.contains('a', 'Watch video')
      .should('have.attr', 'href', 'https://example.com/classes')
      .and('have.attr', 'target', '_blank');
  });

  it('a trainer adds a lesson and saves the course', () => {
    cy.loginAs(TRAINER);
    cy.visit('/trainer/courses/1/content');
    cy.contains('h1', 'Edit course content');

    moduleBox('OOP').within(() => {
      // Saving an empty form shows a warning instead of adding a lesson.
      cy.contains('button', 'Save lesson').click();
      cy.contains('Title is required');

      cy.contains('label', 'Title').next('input').type('Interfaces');
      cy.contains('label', 'URL').next('input').type('https://example.com/interfaces');
      cy.contains('button', 'Save lesson').click();

      cy.contains('li', 'Interfaces');
    });

    cy.contains('button', 'Save changes').click();
    cy.contains('Saved!');
  });

  it('a learner cannot open the trainer editor', () => {
    cy.loginAs(LEARNER);
    cy.visit('/trainer/courses/1/content');
    cy.contains('Access denied');
  });
});
