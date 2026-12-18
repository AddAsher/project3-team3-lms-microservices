import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ProtectedRoute } from '../../../routes/ProtectedRoute';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession, demoUser, signInAs } from '../../../test-utils/session';
import { getDraftCourses, saveDraftCourse } from '../../../services/courseStorage';
import TrainerCoursesPage from './TrainerCoursesPage';

describe('TrainerCoursesPage', () => {
  beforeEach(() => {
    signInAs('TRAINER');
    saveDraftCourse({
      id: 51,
      title: 'Managed Course',
      category: 'Programming',
      summary: 'A course for lifecycle testing.',
      description: 'Description',
      objectives: 'Objectives',
      prerequisites: 'None',
      status: 'DRAFT',
      trainerId: demoUser('TRAINER').id,
      trainerName: 'Marcus Okafor',
    });
  });

  afterEach(clearSession);
  afterEach(() => jest.restoreAllMocks());

  test('filters courses and keeps the draft when archiving is cancelled', async () => {
    const user = userEvent.setup();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);

    render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <TrainerCoursesPage onEdit={jest.fn()} onCreate={jest.fn()} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );

    const search = await screen.findByRole('searchbox', { name: 'Search Your Courses' });
    await user.type(search, 'no matching course');
    expect(screen.queryByRole('heading', { name: 'Managed Course' })).not.toBeInTheDocument();
    await user.clear(search);

    await user.click(screen.getByRole('button', { name: 'DRAFT' }));
    expect(screen.getByRole('button', { name: 'DRAFT' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(confirm).toHaveBeenCalled();
    expect(getDraftCourses()[0].status).toBe('DRAFT');
  });

  test('publishes and archives the authenticated trainer course', async () => {
    const user = userEvent.setup();
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <TrainerCoursesPage onEdit={jest.fn()} onCreate={jest.fn()} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(getDraftCourses()[0].status).toBe('PUBLISHED');
    expect(
      within(screen.getByRole('region', { name: 'Managed courses' })).getByText('PUBLISHED'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(getDraftCourses()[0].status).toBe('ARCHIVED');
    expect(
      within(screen.getByRole('region', { name: 'Managed courses' })).getByText('ARCHIVED'),
    ).toBeInTheDocument();
  });

  test('reports a stale draft when another action already removed it', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <TrainerCoursesPage onEdit={jest.fn()} onCreate={jest.fn()} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );
    const publish = await screen.findByRole('button', { name: 'Publish' });
    localStorage.clear();
    await userEvent.click(publish);
    expect(screen.getByRole('status')).toHaveTextContent('Unable to change course status.');
  });

  test('links each course that is not archived to its M3 content editor', async () => {
    const user = userEvent.setup();
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      <AuthProvider>
        <MemoryRouter>
          <ProtectedRoute>
            <TrainerCoursesPage onEdit={jest.fn()} onCreate={jest.fn()} />
          </ProtectedRoute>
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(
      await screen.findByRole('link', { name: 'Edit content: Managed Course' }),
    ).toHaveAttribute('href', '/trainer/courses/51/content');

    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(
      screen.queryByRole('link', { name: 'Edit content: Managed Course' }),
    ).not.toBeInTheDocument();
  });
});
