import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ProtectedRoute } from '../../../routes/ProtectedRoute';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession, demoUser, signInAs } from '../../../test-utils/session';
import {
  getDraftCourses,
  saveDraftCourse,
  updateDraftCourse,
} from '../../../services/courseStorage';
import { identityService } from '../../../services/identityService';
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

  function renderEdit() {
    return render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <EditCoursePage courseId={42} onBack={jest.fn()} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );
  }

  test('validates required fields and keeps corrections when a stale draft cannot be saved', async () => {
    const user = userEvent.setup();
    renderEdit();
    const title = await screen.findByLabelText('Course Title *');
    const category = screen.getByLabelText('Category *');
    const summary = screen.getByLabelText('Short Summary *');
    await user.clear(title);
    await user.selectOptions(category, '');
    await user.clear(summary);
    const save = screen.getByRole('button', { name: 'Save Changes' });
    await user.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent('Please complete the required fields.');
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(category).toHaveAttribute('aria-invalid', 'true');
    expect(summary).toHaveAttribute('aria-invalid', 'true');
    await user.type(title, 'New title');
    await user.selectOptions(category, 'Programming');
    await user.type(summary, 'New summary');
    await user.type(screen.getByLabelText('Description'), ' updated');
    await user.type(screen.getByLabelText('Learning Objectives'), ' updated');
    await user.type(screen.getByLabelText('Prerequisites'), ' updated');
    localStorage.removeItem('lms-m2-demo-drafts');
    await user.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent('Course was not found.');
    expect(title).toHaveValue('New title');
  });

  test('an admin can assign an active trainer after the directory loads', async () => {
    const trainer = demoUser('TRAINER');
    const other = { ...trainer, id: 'replacement-trainer', firstName: 'Taylor' };
    const directory = jest.spyOn(identityService, 'listUsers').mockResolvedValue({
      content: [trainer, other],
      page: 0,
      size: 50,
      totalElements: 2,
      totalPages: 1,
    });
    try {
      signInAs('ADMIN');
      renderEdit();
      const picker = await screen.findByLabelText('Assigned Trainer');
      await screen.findByRole('option', { name: 'Taylor Okafor' });
      await userEvent.selectOptions(picker, other.id);
      await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
      expect(getDraftCourses()[0]).toMatchObject({
        trainerId: other.id,
        trainerName: 'Taylor Okafor',
      });
    } finally {
      directory.mockRestore();
    }
  });

  test('an admin can see the existing assignment when the trainer directory fails', async () => {
    const directory = jest
      .spyOn(identityService, 'listUsers')
      .mockRejectedValue(new Error('Offline'));
    try {
      signInAs('ADMIN');
      renderEdit();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Active trainers could not be loaded.',
      );
      expect(screen.getByLabelText('Assigned Trainer')).toBeDisabled();
      expect(screen.getByRole('option', { name: 'Marcus Okafor' })).toBeInTheDocument();
    } finally {
      directory.mockRestore();
    }
  });

  test('preserves a previously assigned category outside the current choices', async () => {
    const draft = getDraftCourses()[0];
    expect(updateDraftCourse({ ...draft, category: 'Legacy category', trainerName: '' })).toBe(
      true,
    );
    renderEdit();
    expect(await screen.findByLabelText('Category *')).toHaveValue('Legacy category');
    expect(screen.getByLabelText('Assigned Trainer')).toHaveValue('Not assigned');
  });
});
