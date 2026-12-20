import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LearnerCoursePage } from './LearnerCoursePage';
import * as contentService from '../../services/contentService';
import { AuthProvider } from '../../context/AuthContext';
import { clearSession, signInAs } from '../../test-utils/session';
import type { Role } from '../../types/auth';
import type { LessonProgress } from '../../types/content';

// Opens /courses/:courseId/learn, logged in as `role` (LEARNER = learner1, id 8).
const renderPage = (courseId = 1, role: Role | null = 'LEARNER') => {
  if (role) signInAs(role);
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[`/courses/${courseId}/learn`]}>
        <Routes>
          <Route path="/courses/:courseId/learn" element={<LearnerCoursePage />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
};

describe('LearnerCoursePage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    clearSession();
  });

  test('shows a loading message first', async () => {
    renderPage();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Java Basics' });
  });

  test('shows the outline, completion and time left once loaded', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Java Basics' })).toBeInTheDocument();
    // Loops (15), Classes (20) and Inheritance (25) are the required lessons still to do.
    expect(screen.getByText('25% complete · 1 h left')).toBeInTheDocument();
  });

  test('resumes at the lesson the learner was part-way through', async () => {
    const started = jest.spyOn(contentService, 'markLessonStarted');
    renderPage();
    // learner1 finished Variables and is part-way through Loops.
    expect(await screen.findByRole('heading', { name: 'Loops' })).toBeInTheDocument();
    expect(screen.queryByText('Select a lesson to start')).not.toBeInTheDocument();
    expect(started).not.toHaveBeenCalled(); // already IN_PROGRESS, nothing to save
  });

  test('starts a new learner on the first lesson and saves it as started', async () => {
    jest.spyOn(contentService, 'getLearnerProgress').mockResolvedValue([]);
    const started = jest.spyOn(contentService, 'markLessonStarted');
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Variables' })).toBeInTheDocument();
    await waitFor(() =>
      expect(started).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000008', '101'),
    );
    expect(started).toHaveBeenCalledTimes(1);
  });

  test('saves a lesson as started when the learner opens it for the first time', async () => {
    const started = jest.spyOn(contentService, 'markLessonStarted');
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Variables/ }));
    expect(started).not.toHaveBeenCalled(); // already completed
    await userEvent.click(screen.getByRole('button', { name: /Classes/ }));
    await waitFor(() =>
      expect(started).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000008', '201'),
    );
  });

  test('still shows the lesson when saving "started" fails', async () => {
    jest.spyOn(contentService, 'getLearnerProgress').mockResolvedValue([]);
    jest.spyOn(contentService, 'markLessonStarted').mockRejectedValue(new Error('down'));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Variables' })).toBeInTheDocument();
    await waitFor(() => expect(contentService.markLessonStarted).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('ignores a "started" answer for a lesson the learner has already left', async () => {
    let finishFirst: (row: LessonProgress) => void = () => undefined;
    const started = jest.spyOn(contentService, 'markLessonStarted').mockImplementationOnce(
      () =>
        new Promise<LessonProgress>((resolve) => {
          finishFirst = resolve;
        }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Classes/ }));
    await userEvent.click(screen.getByRole('button', { name: /Inheritance/ }));
    await waitFor(() =>
      expect(started).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000008', '202'),
    );
    await act(async () =>
      finishFirst({
        lessonId: '201',
        learnerId: '00000000-0000-4000-8000-000000000008',
        status: 'IN_PROGRESS',
        completedAt: null,
      }),
    );
    expect(screen.getByRole('heading', { name: 'Inheritance' })).toBeInTheDocument();
  });

  test('hides the time left once every required lesson is done', async () => {
    const done = ['101', '102', '201', '202'].map((lessonId) => ({
      lessonId,
      learnerId: '00000000-0000-4000-8000-000000000008',
      status: 'COMPLETED' as const,
      completedAt: '2026-12-01T10:00:00Z',
    }));
    jest.spyOn(contentService, 'getLearnerProgress').mockResolvedValue(done);
    renderPage();
    expect(await screen.findByText('100% complete')).toBeInTheDocument();
    // Every required lesson is done, so the course opens on the optional one still left.
    expect(screen.getByRole('heading', { name: 'Extra practice' })).toBeInTheDocument();
  });

  test('shows no lesson panel for a course with no lessons', async () => {
    jest.spyOn(contentService, 'getCourseContent').mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No content yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as complete' })).not.toBeInTheDocument();
  });

  test('marks lessons the learner has completed', async () => {
    renderPage();
    const variables = await screen.findByRole('button', { name: /Variables/ });
    expect(variables).toHaveTextContent('✓');
    expect(screen.getByRole('button', { name: /Loops/ })).not.toHaveTextContent('✓');
  });

  test('opens a lesson when the learner clicks it', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Classes/ }));
    expect(screen.getByRole('heading', { name: 'Classes' })).toBeInTheDocument();
    expect(screen.queryByText('Select a lesson to start')).not.toBeInTheDocument();
  });

  test('shows an error message when loading fails', async () => {
    jest.spyOn(contentService, 'getCourseContent').mockRejectedValue(new Error('down'));
    renderPage();
    expect(
      await screen.findByText('Could not load this course. Please try again.'),
    ).toBeInTheDocument();
  });

  test('asks the learner to enrol when they are not enrolled in that course', async () => {
    renderPage(2);
    expect(await screen.findByText('Enrolment required')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Java Basics' })).not.toBeInTheDocument();
  });

  test('treats a missing user as not enrolled', async () => {
    renderPage(1, null);
    expect(await screen.findByText('Enrolment required')).toBeInTheDocument();
  });

  test('marks the open lesson complete: tick in the outline and higher percentage', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Loops/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    expect(await screen.findByText('50% complete · 45 min left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Loops/ })).toHaveTextContent('✓');
    expect(screen.getByText('✓ Completed')).toBeInTheDocument();
  });

  test('shows an error when saving a completed lesson fails', async () => {
    jest.spyOn(contentService, 'markLessonComplete').mockRejectedValue(new Error('down'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete' }));
    expect(
      await screen.findByText('Could not save your progress. Please try again.'),
    ).toBeInTheDocument();
    expect(screen.getByText('25% complete · 1 h left')).toBeInTheDocument();
  });

  test('shows a lesson the learner already finished as completed', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Variables/ }));
    expect(screen.getByText('✓ Completed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as complete' })).not.toBeInTheDocument();
  });
});
