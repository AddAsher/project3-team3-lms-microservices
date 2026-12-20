import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { createApiError } from '../../api/errors';
import { apiClient } from '../../api/client';
import type { Role } from '../../types/auth';
import { makeUser } from '../../test-utils/session';
import {
  CourseDetailsRoute,
  CreateCourseRoute,
  EditCourseRoute,
  TrainerCoursesRoute,
} from './courseRouteElements';
import CoursesPage from './CoursesPage/CoursesPage';
import { LearnerCoursePage } from '../content/LearnerCoursePage';
import EnrollmentsPage from '../enrollments/EnrollmentsPage';
import AssignmentsPage from '../assignments/AssignmentsPage';
import type { Enrollment } from '../../types/enrollment';

jest.mock('../../services/env', () => ({
  API_BASE_URL: 'http://localhost:8080',
  IS_DEV: false,
  MOCK_IDENTITY: false,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));
jest.mock('../../context/AuthContext', () => ({ useAuth: jest.fn() }));

const course = {
  id: 42,
  title: 'Mobile Java',
  category: 'Mobile Development',
  summary: 'Build an app',
  description: 'A practical course',
  objectives: 'Write Java',
  prerequisites: 'None',
  trainerId: '00000000-0000-4000-8000-000000000003',
  trainerName: 'Marcus Okafor',
  status: 'DRAFT',
};
const backendCourseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
const adapter = apiClient.defaults.adapter;
let categories: string[];
let stored: typeof course | undefined;
let enrollment: Enrollment | undefined;
const enrolmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';

function currentApiEnrollment(row: Enrollment) {
  return {
    id: String(row.id),
    learnerId: row.learnerId,
    courseId: backendCourseId,
    status: row.status === 'ENROLLED' ? 'CONFIRMED' : row.status,
    requestedAt: row.lastEnrolledAt ?? '2026-12-05T00:00:00Z',
  };
}

function signIn(role: Role, id: string) {
  jest.mocked(useAuth).mockReturnValue({
    user: makeUser({
      id,
      roles: [role],
      firstName: 'Demo',
      lastName: 'User',
      email: 'demo@lms.test',
    }),
    isAuthenticated: true,
    login: jest.fn(),
    logout: jest.fn(),
    hasRole: (...roles) => roles.includes(role),
    updateUser: jest.fn(),
    isInitializing: false,
    sessionExpired: false,
  });
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/trainer/courses" element={<TrainerCoursesRoute />} />
        <Route path="/trainer/courses/:courseId/edit" element={<EditCourseRoute />} />
        <Route path="/courses/create" element={<CreateCourseRoute />} />
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/courses/:courseId" element={<CourseDetailsRoute />} />
        <Route path="/courses/:courseId/learn" element={<LearnerCoursePage />} />
        <Route path="/enrollments" element={<EnrollmentsPage />} />
        <Route path="/assignments" element={<AssignmentsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  categories = ['Programming'];
  stored = undefined;
  enrollment = undefined;
  apiClient.defaults.adapter = async (config) => {
    const path = `${config.method} ${config.url}`;
    let data: unknown;
    let responseStatus = 200;
    switch (path) {
      case 'get /courses/categories':
        data = [...categories];
        break;
      case 'post /courses/categories': {
        const { name } = JSON.parse(config.data) as { name: string };
        categories.push(name);
        data = { name };
        break;
      }
      case 'get /courses/managed':
        data = stored ? [stored] : [];
        break;
      case 'get /admin/users':
        data = {
          totalPages: 2,
          content:
            config.params.page === 0
              ? [
                  {
                    id: '00000000-0000-4000-8000-000000000003',
                    firstName: 'Marcus',
                    lastName: 'Okafor',
                  },
                ]
              : [
                  {
                    id: '00000000-0000-4000-8000-000000000004',
                    firstName: 'Sofia',
                    lastName: 'Rossi',
                  },
                ],
        };
        break;
      case 'post /courses':
        stored = { ...course, ...JSON.parse(config.data) };
        data = stored;
        break;
      case 'put /courses/42':
        stored = { ...course, ...JSON.parse(config.data) };
        data = stored;
        break;
      case 'patch /courses/42/publish':
        stored = { ...stored!, status: 'PUBLISHED' };
        data = stored;
        break;
      case 'get /courses':
        data =
          typeof config.params?.q === 'string'
            ? stored?.status === 'PUBLISHED'
              ? { content: [{ id: backendCourseId, title: stored.title }] }
              : { content: [] }
            : stored?.status === 'PUBLISHED'
              ? [stored]
              : [];
        break;
      case 'get /courses/42':
        data = stored;
        break;
      case `get /courses/${backendCourseId}`:
        data = stored
          ? {
              id: backendCourseId,
              title: stored.title,
              description: stored.description,
              status: stored.status,
            }
          : null;
        break;
      case 'get /enrollments':
        data = enrollment ? [enrollment, { ...enrollment, id: 24, courseId: 99 }] : [];
        break;
      case 'get /courses/42/enrolments/me':
        if (!enrollment) {
          throw createApiError(
            404,
            'NOT_FOUND',
            'Enrolment not found',
            '/courses/42/enrolments/me',
          );
        }
        data = currentApiEnrollment(enrollment);
        break;
      case `get /courses/${backendCourseId}/enrolments/me`:
        if (!enrollment) {
          throw createApiError(
            404,
            'NOT_FOUND',
            'Enrolment not found',
            `/courses/${backendCourseId}/enrolments/me`,
          );
        }
        data = currentApiEnrollment(enrollment);
        break;
      case 'get /enrolments/me':
        data = enrollment ? [currentApiEnrollment(enrollment)] : [];
        break;
      case `post /courses/${backendCourseId}/enrolments`:
        enrollment = {
          id: enrolmentId,
          courseId: 42,
          learnerId: '00000000-0000-4000-8000-000000000008',
          lastEnrolledAt: '2026-12-05T00:00:00Z',
          status: 'PENDING',
        };
        data = currentApiEnrollment(enrollment);
        responseStatus = 202;
        break;
      case 'post /courses/42/enrolments':
        enrollment = {
          id: enrolmentId,
          courseId: 42,
          learnerId: '00000000-0000-4000-8000-000000000008',
          lastEnrolledAt: '2026-12-05T00:00:00Z',
          status: 'PENDING',
        };
        data = currentApiEnrollment(enrollment);
        responseStatus = 202;
        break;
      case `get /enrolments/${enrolmentId}`:
        enrollment = { ...enrollment!, status: 'CONFIRMED' };
        data = currentApiEnrollment(enrollment);
        break;
      case 'get /courses/42/modules':
        if (!enrollment || enrollment.status === 'UNENROLLED') {
          throw createApiError(403, 'FORBIDDEN', 'Enrollment required', '/courses/42/modules');
        }
        data = [
          {
            id: 7,
            courseId: 42,
            title: 'First module',
            position: 0,
            lessons: [
              {
                id: 10,
                moduleId: 7,
                title: 'First lesson',
                lessonType: 'ARTICLE',
                resourceUrl: 'https://example.com/lesson',
                position: 0,
                required: true,
              },
            ],
          },
        ];
        break;
      case 'get /courses/42/progress':
        data = { lessons: [] };
        break;
      case 'put /lessons/10/progress':
        expect(JSON.parse(config.data)).toEqual({ status: 'COMPLETED' });
        data = {
          learnerId: '00000000-0000-4000-8000-000000000008',
          lessonId: 10,
          status: 'COMPLETED',
        };
        break;
      case `get /courses/${backendCourseId}/assessments`:
        data = [
          {
            id: 11,
            courseId: backendCourseId,
            title: 'Java basics quiz',
            status: 'PUBLISHED',
            passMark: 75,
            attemptLimit: 1,
          },
        ];
        break;
      case 'get /assessments/11/attempts':
        data = [];
        break;
      case 'get /assessments/11':
        data = {
          id: 11,
          courseId: backendCourseId,
          title: 'Java basics quiz',
          status: 'PUBLISHED',
          passMark: 75,
          attemptLimit: 1,
        };
        break;
      case 'get /assessments/11/questions':
        data = [
          {
            id: 12,
            position: 1,
            prompt: 'What is Java?',
            type: 'SINGLE_CHOICE',
            options: ['A language', 'A browser', 'A folder', 'An image'],
          },
        ];
        break;
      case 'post /assessments/11/attempts':
        expect(JSON.parse(config.data)).toEqual({
          answers: [{ questionId: '12', selectedOptions: [0] }],
        });
        data = {
          id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
          assessmentId: '11',
          learnerId: '00000000-0000-4000-8000-000000000008',
          attemptNumber: 1,
          score: 1,
          maximumScore: 1,
          passed: true,
          submittedAt: '2026-12-05T00:00:00Z',
        };
        break;
      default:
        throw new Error(`Unexpected request ${path}`);
    }
    return { data, status: responseStatus, statusText: 'OK', headers: {}, config };
  };
});

afterEach(() => {
  apiClient.defaults.adapter = adapter;
  jest.restoreAllMocks();
});

test('learner enrolls from the catalogue details and can complete a lesson and an assessment', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  stored = { ...course, status: 'PUBLISHED' };
  open('/courses/42');

  expect(await screen.findByText('Enrol in this course to see its lessons.')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: 'Enroll in course' }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
  expect(
    await screen.findByRole('link', { name: 'Access course' }, { timeout: 5000 }),
  ).toBeVisible();
  expect(enrollment).toMatchObject({ courseId: 42, status: 'CONFIRMED' });
  expect(await screen.findByText('First lesson')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Start learning: Mobile Java' })).toBeVisible();
  await userEvent.click(await screen.findByRole('link', { name: 'Access course' }));
  expect(await screen.findByRole('heading', { name: 'First lesson' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
  expect(await screen.findByText('✓ Completed')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Open assessment: Java basics quiz' }));
  await userEvent.click(await screen.findByRole('radio', { name: 'A language' }));
  await userEvent.click(screen.getByRole('button', { name: 'Submit Assessment' }));
  expect(await screen.findByText('Score: 1 / 1')).toBeVisible();
});

test('learner sees confirmed status but no unsupported unenrolment action', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  stored = { ...course, status: 'PUBLISHED' };
  enrollment = {
    id: 23,
    courseId: 42,
    learnerId: '00000000-0000-4000-8000-000000000008',
    lastEnrolledAt: '2026-12-05T00:00:00Z',
    status: 'ENROLLED',
  };
  const page = open('/courses/42');
  expect(await screen.findByText('First lesson')).toBeVisible();
  expect(await screen.findByRole('link', { name: 'Access course' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Unenroll' })).not.toBeInTheDocument();
  page.unmount();

  open('/courses/42/learn');
  expect(await screen.findByRole('heading', { name: 'First lesson' })).toBeVisible();
});

test('the enrollment page displays its authenticated backend enrollment', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  stored = { ...course, status: 'PUBLISHED' };
  enrollment = {
    id: 23,
    courseId: 42,
    learnerId: '00000000-0000-4000-8000-000000000008',
    lastEnrolledAt: '2026-12-05T00:00:00Z',
    status: 'ENROLLED',
  };
  open('/enrollments');
  expect(await screen.findByRole('heading', { name: 'Mobile Java' })).toBeVisible();
  expect(screen.queryByRole('note')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Access Mobile Java' })).not.toBeInTheDocument();
});

test('the assignments page lists assessments only for confirmed backend enrollments', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  stored = { ...course, status: 'PUBLISHED' };
  enrollment = {
    id: 23,
    courseId: 42,
    learnerId: '00000000-0000-4000-8000-000000000008',
    lastEnrolledAt: '2026-12-05T00:00:00Z',
    status: 'ENROLLED',
  };
  open('/assignments');
  expect(await screen.findByRole('heading', { name: 'Java basics quiz' })).toBeVisible();
  expect(screen.getByText('Not attempted yet')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('admin adds a category, trainer publishes a course in it, and learner can find it', async () => {
  signIn('ADMIN', '00000000-0000-4000-8000-000000000001');
  const admin = open('/trainer/courses');
  await userEvent.type(screen.getByLabelText('Category name'), 'Mobile Development');
  await userEvent.click(screen.getByRole('button', { name: 'Add Category' }));
  expect(await screen.findByText('Category “Mobile Development” added.')).toBeVisible();
  admin.unmount();

  signIn('TRAINER', '00000000-0000-4000-8000-000000000003');
  const trainer = open('/courses/create');
  await screen.findByRole('option', { name: 'Mobile Development' });
  await userEvent.type(screen.getByLabelText('Course Title *'), 'Mobile Java');
  await userEvent.selectOptions(screen.getByLabelText('Category *'), 'Mobile Development');
  await userEvent.type(screen.getByLabelText('Short Summary *'), 'Build an app');
  await userEvent.click(screen.getByRole('button', { name: 'Save Draft' }));
  expect(await screen.findByRole('heading', { name: 'Mobile Java' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Add Category' })).not.toBeInTheDocument();
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
  expect(await screen.findByText('Course publish action completed.')).toBeVisible();
  expect(stored).toMatchObject({
    category: 'Mobile Development',
    trainerId: '00000000-0000-4000-8000-000000000003',
    status: 'PUBLISHED',
  });
  trainer.unmount();

  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  open('/courses');
  await screen.findByRole('option', { name: 'Mobile Development' });
  await userEvent.selectOptions(screen.getByLabelText('Category'), 'Mobile Development');
  await userEvent.click(screen.getByRole('button', { name: 'View Details' }));
  expect(await screen.findByRole('heading', { name: 'Mobile Java' })).toBeVisible();
});

test('trainer loads a stored draft by URL, edits it, and returns to course management', async () => {
  signIn('TRAINER', '00000000-0000-4000-8000-000000000003');
  stored = { ...course };
  open('/trainer/courses/42/edit');
  const title = await screen.findByLabelText('Course Title *');
  expect(title).toHaveValue('Mobile Java');
  await userEvent.clear(title);
  await userEvent.type(title, 'Mobile Java updated');
  await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByRole('heading', { name: 'Mobile Java updated' })).toBeVisible();
  expect(stored).toMatchObject({ title: 'Mobile Java updated', status: 'DRAFT' });
});

test('admin can reassign a draft to a trainer from the next directory page', async () => {
  signIn('ADMIN', '00000000-0000-4000-8000-000000000001');
  stored = { ...course };
  open('/trainer/courses/42/edit');

  const trainer = await screen.findByLabelText('Assigned Trainer');
  expect(trainer).toHaveValue('00000000-0000-4000-8000-000000000003');
  await screen.findByRole('option', { name: 'Sofia Rossi' });
  await userEvent.selectOptions(trainer, '00000000-0000-4000-8000-000000000004');
  await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

  expect(await screen.findByRole('heading', { name: course.title })).toBeVisible();
  expect(stored).toMatchObject({
    trainerId: '00000000-0000-4000-8000-000000000004',
    status: 'DRAFT',
  });
});

test('admin sees that the active trainer directory failed to load', async () => {
  signIn('ADMIN', '00000000-0000-4000-8000-000000000001');
  stored = { ...course };
  const respond = apiClient.defaults.adapter as import('axios').AxiosAdapter;
  apiClient.defaults.adapter = (config) =>
    config.url === '/admin/users' ? Promise.reject(new Error('offline')) : respond(config);

  open('/trainer/courses/42/edit');
  expect(await screen.findByRole('alert')).toHaveTextContent('Active trainers could not be loaded');
  expect(screen.getByLabelText('Assigned Trainer')).toBeDisabled();
});

test('trainer sees an error if the managed course list cannot load', async () => {
  signIn('TRAINER', '00000000-0000-4000-8000-000000000003');
  apiClient.defaults.adapter = async () => {
    throw new Error('offline');
  };
  open('/trainer/courses/42/edit');
  expect(await screen.findByRole('alert')).toHaveTextContent('Course could not be loaded');
});

test('learner can return to the catalogue if the course was archived', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  const respond = apiClient.defaults.adapter as import('axios').AxiosAdapter;
  apiClient.defaults.adapter = (config) =>
    config.url === '/courses/42' ? Promise.reject(new Error('not found')) : respond(config);

  open('/courses/42');
  expect(await screen.findByRole('alert')).toHaveTextContent('Course could not be loaded');
  await userEvent.click(screen.getByRole('button', { name: 'Back to Courses' }));
  expect(await screen.findByRole('heading', { name: 'Explore Courses' })).toBeVisible();
});

test('catalogue stays available if categories fail to load', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  stored = { ...course, status: 'PUBLISHED' };
  const respond = apiClient.defaults.adapter as import('axios').AxiosAdapter;
  apiClient.defaults.adapter = (config) =>
    config.url === '/courses/categories' ? Promise.reject(new Error('offline')) : respond(config);

  open('/courses');
  expect(await screen.findByText('Course categories could not be loaded.')).toBeVisible();
  expect(screen.getByRole('heading', { name: course.title })).toBeVisible();
});

test('admin can retry a failed category submission without retyping the name', async () => {
  signIn('ADMIN', '00000000-0000-4000-8000-000000000001');
  const respond = apiClient.defaults.adapter as import('axios').AxiosAdapter;
  apiClient.defaults.adapter = (config) =>
    config.method === 'post' ? Promise.reject(new Error('offline')) : respond(config);

  open('/trainer/courses');
  const category = screen.getByLabelText('Category name');
  const submit = screen.getByRole('button', { name: 'Add Category' });
  await userEvent.type(category, 'Mobile Development');
  await userEvent.click(submit);
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(category).toHaveValue('Mobile Development');

  apiClient.defaults.adapter = respond;
  await userEvent.click(submit);
  expect(await screen.findByText('Category “Mobile Development” added.')).toBeVisible();
});

test('course manager reports a failed list request', async () => {
  signIn('TRAINER', '00000000-0000-4000-8000-000000000003');
  apiClient.defaults.adapter = async () => {
    throw new Error('offline');
  };

  open('/trainer/courses');
  expect(await screen.findByText('Courses could not be loaded.')).toBeVisible();
});
