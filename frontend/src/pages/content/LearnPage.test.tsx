import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import * as contentService from '../../services/contentService';
import { clearSession, signInAs } from '../../test-utils/session';
import type { Role } from '../../types/auth';
import LearnPage from './LearnPage';

// Uses the mock content (every MOCK_* flag is true in Jest): learner1 (id 8) is enrolled in
// course 1, Java Fundamentals, and has finished 1 of its 4 required lessons (25%).
const renderAs = (role: Role) => {
  signInAs(role);
  render(
    <AuthProvider>
      <MemoryRouter>
        <LearnPage />
      </MemoryRouter>
    </AuthProvider>,
  );
};

const course = (id: number, title: string, completionPercent: number) => ({
  courseId: String(id),
  title,
  completionPercent,
});

describe('LearnPage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    clearSession();
  });

  test('shows a loading message first', async () => {
    renderAs('LEARNER');
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Java Fundamentals' });
  });

  test("lists the learner's enrolled courses with their progress", async () => {
    renderAs('LEARNER');
    expect(screen.getByRole('heading', { level: 1, name: 'Learn' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
    expect(screen.getByText('25% complete')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Java Fundamentals progress' })).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
    expect(
      screen.getByRole('link', { name: 'Continue learning: Java Fundamentals' }),
    ).toHaveAttribute('href', '/courses/1/learn');
    expect(screen.queryByRole('link', { name: /Edit content/ })).not.toBeInTheDocument();
  });

  test.each([
    [0, 'Start learning'],
    [40, 'Continue learning'],
    [100, 'Review course'],
  ])('at %i%% the link says "%s"', async (percent, label) => {
    jest.spyOn(contentService, 'getLearnerCourses').mockResolvedValue([course(3, 'SQL', percent)]);
    renderAs('LEARNER');
    expect(await screen.findByRole('link', { name: `${label}: SQL` })).toHaveAttribute(
      'href',
      '/courses/3/learn',
    );
  });

  test('points a learner with no enrolments to the catalog', async () => {
    jest.spyOn(contentService, 'getLearnerCourses').mockResolvedValue([]);
    renderAs('LEARNER');
    expect(await screen.findByText('You are not enrolled in any courses yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the catalog' })).toHaveAttribute(
      'href',
      '/courses',
    );
  });

  test('lists the courses a trainer can edit', async () => {
    jest
      .spyOn(contentService, 'getTrainerCourses')
      .mockResolvedValue([{ courseId: '1', title: 'Java Fundamentals' }]);
    renderAs('TRAINER');
    expect(
      await screen.findByRole('link', { name: 'Edit content: Java Fundamentals' }),
    ).toHaveAttribute('href', '/trainer/courses/1/content');
    expect(screen.queryByRole('link', { name: /learning/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  test('points a trainer with no courses to course management', async () => {
    jest.spyOn(contentService, 'getTrainerCourses').mockResolvedValue([]);
    renderAs('TRAINER');
    expect(await screen.findByText('You have no courses yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage your courses' })).toHaveAttribute(
      'href',
      '/trainer/courses',
    );
  });

  test('shows an error when the courses cannot be loaded', async () => {
    jest.spyOn(contentService, 'getLearnerCourses').mockRejectedValue(new Error('down'));
    renderAs('LEARNER');
    expect(
      await screen.findByText('Could not load your courses. Please try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/not enrolled/)).not.toBeInTheDocument();
  });
});
