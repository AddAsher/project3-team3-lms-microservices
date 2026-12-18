import { API_MODE, API_URL, runId } from '../../support/commands';

const describeApi = API_MODE ? describe : describe.skip;

describeApi('M2 course lifecycle', () => {
  it('creates a draft, publishes its details to the catalogue, and archives it', () => {
    const title = `Accessible Forms ${runId()}`;
    const objectives = 'Build a keyboard-accessible registration form.';
    const prerequisites = 'Basic HTML and CSS.';

    cy.intercept('POST', '**/api/v1/courses').as('create');
    cy.intercept('PATCH', '**/api/v1/courses/*/publish').as('publish');
    cy.intercept('POST', '**/api/v1/courses/*/archive').as('archive');

    cy.loginAs('trainer1@lms.test');
    cy.contains('nav a', 'Manage Courses').click();
    cy.contains('button', 'Create Course').click();
    cy.get('#course-title').type(title);
    cy.get('#course-category').select('Web Development');
    cy.get('#course-summary').type('Design forms for keyboard and screen reader users.');
    cy.get('#course-objectives').type(objectives);
    cy.get('#course-prerequisites').type(prerequisites);
    cy.contains('button', 'Save Draft').click();
    cy.wait('@create').its('response.statusCode').should('eq', 201);
    cy.location('pathname').should('eq', '/trainer/courses');

    cy.contains('article', title).within(() => {
      cy.contains('DRAFT').should('be.visible');
      cy.contains('button', 'Publish').click();
    });
    cy.wait('@publish').its('response.body.status').should('eq', 'PUBLISHED');

    cy.contains('nav a', /^Courses$/).click();
    cy.get('#course-search').type(title);
    cy.get('#course-category').select('Web Development');
    cy.contains('article', title).contains('button', 'View Details').click();
    cy.contains('h1', title).should('be.visible');
    cy.contains(objectives).should('be.visible');
    cy.contains(prerequisites).should('be.visible');
    cy.viewport('iphone-x');
    cy.contains('h1', title).should('be.visible');
    cy.get('main.details-page').should(([page]) => {
      expect(page.scrollWidth).to.be.at.most(page.clientWidth);
    });
    cy.viewport(1280, 800);

    cy.contains('nav a', 'Manage Courses').click();
    cy.contains('article', title).contains('button', 'Archive').click();
    cy.wait('@archive').its('response.body.status').should('eq', 'ARCHIVED');
    cy.contains('article', title).should('contain.text', 'ARCHIVED');

    cy.contains('nav a', /^Courses$/).click();
    cy.get('#course-search').type(title);
    cy.contains('h2', title).should('not.exist');
    cy.contains('No courses found').should('be.visible');
  });

  it('lets an admin reassign a draft to another active trainer', () => {
    const title = `Trainer Assignment ${runId()}`;
    cy.intercept('PUT', '**/api/v1/courses/*').as('edit');

    cy.loginAs('admin1@lms.test');
    cy.contains('nav a', 'Manage Courses').click();
    cy.contains('button', 'Create Course').click();
    cy.get('#course-title').type(title);
    cy.get('#course-category').select('Programming');
    cy.get('#course-summary').type('Practice the trainer assignment workflow.');
    cy.get('#assigned-trainer').select('3');
    cy.contains('button', 'Save Draft').click();

    cy.contains('article', title).contains('button', 'Edit').click();
    cy.get('#edit-trainer').should('have.value', '3').select('4');
    cy.contains('button', 'Save Changes').click();
    cy.wait('@edit').its('response.body.trainerId').should('eq', 4);
    cy.contains('article', title).contains('button', 'Archive').click();
    cy.contains('article', title).should('contain.text', 'ARCHIVED');
  });

  it('lets a learner enroll, complete a lesson, submit a quiz, and unenroll', () => {
    const title = `Learner workflow ${runId()}`;
    let coursePath: string;
    let trainerToken: string;

    cy.apiToken('trainer1@lms.test').then((token) => {
      trainerToken = token;
      const request = (method: string, path: string, body?: object) =>
        cy.request({
          method,
          url: `${API_URL}${path}`,
          headers: { Authorization: `Bearer ${token}` },
          body,
        });
      request('POST', '/courses', {
        title,
        category: 'Programming',
        summary: 'Practice the learner journey.',
        trainerId: 3,
      })
        .then(({ body }) => {
          coursePath = `/courses/${body.id}`;
          return request('POST', `${coursePath}/modules`, { title: 'Practice module' });
        })
        .then(({ body }) =>
          request('POST', `/modules/${body.id}/lessons`, {
            title: 'Practice lesson',
            lessonType: 'ARTICLE',
            resourceUrl: 'https://example.com/lesson',
          }),
        )
        .then(() =>
          request('POST', `${coursePath}/question-bank`, {
            prompt: 'Which option is a programming language?',
            optionA: 'Java',
            optionB: 'PDF',
            optionC: 'JPEG',
            optionD: 'PNG',
            correctOption: 'A',
            points: 1,
          }),
        )
        .then(({ body }) =>
          request('POST', `${coursePath}/assessments`, {
            title: 'Practice quiz',
            questionIds: [body.id],
            attemptLimit: 1,
          }),
        )
        .then(({ body }) =>
          request('PATCH', `${coursePath}/publish`).then(() =>
            request('PATCH', `/assessments/${body.id}/publish`),
          ),
        );
    });

    cy.loginAs('learner1@lms.test');
    cy.then(() => cy.visit(coursePath));
    cy.contains('button', 'Enroll in course').click();
    cy.contains('button', 'Confirm enrollment').click();
    cy.contains('a', 'Access course').click();
    cy.contains('button', 'Practice lesson').click();
    cy.contains('button', 'Mark as complete').click();
    cy.contains('100% complete').should('be.visible');
    cy.get('button[aria-label="Open assessment: Practice quiz"]').click();
    cy.contains('label', 'Java').click();
    cy.contains('button', 'Submit Assessment').click();
    cy.contains('Score: 1 / 1').should('be.visible');
    cy.contains('a', 'Back to course details').click();
    cy.contains('button', 'Unenroll').click();
    cy.contains('button', 'Enroll again').should('be.visible');
    cy.then(() =>
      cy.request({
        method: 'POST',
        url: `${API_URL}${coursePath}/archive`,
        headers: { Authorization: `Bearer ${trainerToken}` },
      }),
    );
  });
});
