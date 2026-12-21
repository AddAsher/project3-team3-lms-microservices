import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../../context/AuthContext';
import { createApiError } from '../../../api/errors';
import * as contentService from '../../../services/contentService';
import { clearSession, signInAs } from '../../../test-utils/session';
import type { Role } from '../../../types/auth';
import { CourseCurriculum } from './CourseCurriculum';

// Uses the mock content: course 1 has "Java Basics" (3 lessons) and "OOP" (2 lessons).
const renderFor = (role: Role, courseId = 1, courseTitle = 'Java Fundamentals') => {
  signInAs(role);
  render(
    <AuthProvider>
      <MemoryRouter>
        <CourseCurriculum courseId={courseId} courseTitle={courseTitle} />
      </MemoryRouter>
    </AuthProvider>,
  );
};

describe('CourseCurriculum', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    clearSession();
  });

  test('shows a loading message first', async () => {
    renderFor('LEARNER');
    expect(screen.getByText('Loading the curriculum…')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Start learning/ })).not.toBeInTheDocument();
    await screen.findByRole('list', { name: 'Java Fundamentals modules' });
  });

  test('lists the modules in order with their lessons', async () => {
    renderFor('LEARNER');
    const outline = await screen.findByRole('list', { name: 'Java Fundamentals modules' });
    const modules = within(outline)
      .getAllByRole('listitem')
      .filter((item) => item.parentElement === outline);
    expect(modules.map((item) => item.querySelector('strong')?.textContent)).toEqual([
      'Java Basics',
      'OOP',
    ]);
    expect(modules[0]).toHaveTextContent('(3 lessons)');
    expect(within(modules[0]).getByText('Variables')).toBeInTheDocument();
    expect(within(modules[0]).getByText('VIDEO · 10 min')).toBeInTheDocument();
  });

  test('says "1 lesson" and leaves out a missing duration', async () => {
    jest.spyOn(contentService, 'getCourseContent').mockResolvedValue([
      {
        id: '1',
        courseId: '1',
        title: 'Only',
        position: 1,
        lessons: [
          {
            id: '9',
            moduleId: '1',
            title: 'Read me',
            lessonType: 'LINK',
            resourceUrl: 'https://example.com',
            position: 1,
            required: false,
          },
        ],
      },
    ]);
    renderFor('LEARNER');
    expect(await screen.findByText(/\(1 lesson\)/)).toBeInTheDocument();
    expect(screen.getByText('LINK')).toBeInTheDocument();
  });

  test('gives learners a "Start learning" link', async () => {
    renderFor('LEARNER');
    expect(
      await screen.findByRole('link', { name: 'Start learning: Java Fundamentals' }),
    ).toHaveAttribute('href', '/courses/1/learn');
  });

  test('gives trainers the outline but no "Start learning" link', async () => {
    renderFor('TRAINER');
    await screen.findByRole('list', { name: 'Java Fundamentals modules' });
    expect(screen.queryByRole('link', { name: /Start learning/ })).not.toBeInTheDocument();
  });

  test('says so when the course has no modules', async () => {
    renderFor('LEARNER', 5, 'Cloud Foundations');
    expect(await screen.findByText('Cloud Foundations has no modules yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Start learning/ })).not.toBeInTheDocument();
  });

  test('asks a learner who is not enrolled to enrol, without the link', async () => {
    jest
      .spyOn(contentService, 'getCourseContent')
      .mockRejectedValue(
        createApiError(
          403,
          'ACTIVE_ENROLLMENT_REQUIRED',
          'Enrol first',
          '/api/v1/courses/1/modules',
        ),
      );
    renderFor('LEARNER');
    expect(await screen.findByText('Enrol in this course to see its lessons.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Start learning/ })).not.toBeInTheDocument();
  });

  test('shows an error when the curriculum cannot be loaded', async () => {
    jest.spyOn(contentService, 'getCourseContent').mockRejectedValue(new Error('down'));
    renderFor('LEARNER');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the curriculum.');
    expect(screen.queryByRole('link', { name: /Start learning/ })).not.toBeInTheDocument();
  });
});
