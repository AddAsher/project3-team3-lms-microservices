import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import { ProtectedRoute } from '../../routes/ProtectedRoute';
import { getDraftCourses } from '../../services/courseStorage';
import { clearSession, signInAs } from '../../test-utils/session';
import {
  CourseDetailsRoute,
  CreateCourseRoute,
  EditCourseRoute,
  TrainerCoursesRoute,
} from './courseRouteElements';
import CoursesPage from './CoursesPage/CoursesPage';

function open(path: string) {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <ProtectedRoute>
          <Routes>
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/courses/:courseId" element={<CourseDetailsRoute />} />
            <Route path="/courses/create" element={<CreateCourseRoute />} />
            <Route path="/trainer/courses" element={<TrainerCoursesRoute />} />
            <Route path="/trainer/courses/:courseId/edit" element={<EditCourseRoute />} />
          </Routes>
        </ProtectedRoute>
      </MemoryRouter>
    </AuthProvider>,
  );
}

beforeEach(() => signInAs('TRAINER'));
afterEach(clearSession);

test('navigates from catalogue to course details and back', async () => {
  open('/courses');
  const details = await screen.findAllByRole('button', { name: 'View Details' });
  await userEvent.click(details[0]);
  expect(screen.getByRole('heading', { name: 'Java Fundamentals' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /Back to Courses/ }));
  expect(await screen.findByRole('heading', { name: 'Explore Courses' })).toBeVisible();
});

test('a learner can enroll from the course details page', async () => {
  signInAs('LEARNER');
  open('/courses/2');

  await userEvent.click(await screen.findByRole('button', { name: 'Enroll in course' }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirm enrollment' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'You are enrolled in React Development.',
  );
});

test.each(['/courses/missing', '/courses/999999'])(
  'returns to the catalogue from %s',
  async (path) => {
    open(path);
    expect(await screen.findByRole('heading', { name: 'Explore Courses' })).toBeVisible();
  },
);

test('redirects invalid edit URLs to course management', async () => {
  open('/trainer/courses/0/edit');
  expect(await screen.findByRole('heading', { name: 'Manage Courses' })).toBeVisible();
});

test('creates and edits a draft through course management routes', async () => {
  open('/trainer/courses');
  await userEvent.click(await screen.findByRole('button', { name: '+ Create Course' }));
  fireEvent.change(screen.getByLabelText('Course Title *'), { target: { value: 'Java practice' } });
  await userEvent.selectOptions(screen.getByLabelText('Category *'), 'Programming');
  fireEvent.change(screen.getByLabelText('Short Summary *'), {
    target: { value: 'Practice Java' },
  });
  fireEvent.change(screen.getByLabelText('Full Description'), {
    target: { value: 'Practice with exercises' },
  });
  fireEvent.change(screen.getByLabelText('Learning Objectives'), {
    target: { value: 'Work with variables' },
  });
  fireEvent.change(screen.getByLabelText('Prerequisites'), { target: { value: 'None' } });
  await userEvent.click(screen.getByRole('button', { name: 'Save Draft' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));

  const summary = screen.getByLabelText('Short Summary *');
  await userEvent.clear(summary);
  await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(screen.getByText('Please complete the required fields.')).toBeVisible();
  await userEvent.selectOptions(screen.getByLabelText('Category *'), 'Web Development');
  fireEvent.change(summary, { target: { value: 'Build a Java web service' } });
  await userEvent.clear(screen.getByLabelText('Description'));
  fireEvent.change(screen.getByLabelText('Description'), {
    target: { value: 'Build a sample service' },
  });
  fireEvent.change(screen.getByLabelText('Learning Objectives'), {
    target: { value: 'Work with variables and HTTP' },
  });
  await userEvent.clear(screen.getByLabelText('Prerequisites'));
  fireEvent.change(screen.getByLabelText('Prerequisites'), {
    target: { value: 'Java fundamentals' },
  });
  await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByText('Build a Java web service')).toBeVisible();
  expect(getDraftCourses()).toEqual([
    expect.objectContaining({
      category: 'Web Development',
      description: 'Build a sample service',
      objectives: 'Work with variables and HTTP',
      prerequisites: 'Java fundamentals',
    }),
  ]);
});
