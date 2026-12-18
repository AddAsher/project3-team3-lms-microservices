import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ProtectedRoute } from '../../../routes/ProtectedRoute';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession, demoUser, signInAs } from '../../../test-utils/session';
import { getDraftCourses, saveDraftCourse } from '../../../services/courseStorage';
import EditCoursePage from './EditCoursePage';

describe('EditCoursePage', () => {
  beforeEach(() => {
    signInAs('TRAINER');
    saveDraftCourse({
      id: 42,
      title: 'Original Course',
      category: 'Programming',
      summary: 'Original summary',
      description: 'Description',
      objectives: 'Objectives',
      prerequisites: 'None',
      status: 'DRAFT',
      trainerId: demoUser('TRAINER').id,
      trainerName: 'Marcus Okafor',
    });
  });

  afterEach(clearSession);

  test('updates the existing draft without creating a duplicate', async () => {
    const user = userEvent.setup();
    const onBack = jest.fn();

    render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <EditCoursePage courseId={42} onBack={onBack} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );

    const title = await screen.findByLabelText('Course Title *');
    await user.clear(title);
    await user.type(title, 'Updated Course');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(onBack).toHaveBeenCalled();
    expect(getDraftCourses()).toHaveLength(1);
    expect(getDraftCourses()[0].title).toBe('Updated Course');
  });

  test('shows a missing draft and returns to course management', async () => {
    const onBack = jest.fn();
    render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <EditCoursePage courseId={999} onBack={onBack} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Course Not Found' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Courses' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
