import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { createApiError } from '../../api/errors';
import { apiClient } from '../../api/client';
import type { Role } from '../../types/auth';
import { makeUser } from '../../test-utils/session';
import CourseDetailsPage from './CourseDetailsPage/CourseDetailsPage';
import { LearnerCoursePage } from '../content/LearnerCoursePage';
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
const adapter = apiClient.defaults.adapter;
let enrollment: Enrollment | undefined;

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
        <Route
          path="/courses/:courseId"
          element={
            <CourseDetailsPage
              course={{ ...course, trainer: course.trainerName, status: 'PUBLISHED' }}
              onBack={() => undefined}
              learnerId="00000000-0000-4000-8000-000000000008"
            />
          }
        />
        <Route path="/courses/:courseId/learn" element={<LearnerCoursePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  enrollment = undefined;
  apiClient.defaults.adapter = async (config) => {
    const path = `${config.method} ${config.url}`;
    let data: unknown;
    switch (path) {
      case 'get /enrollments':
        data = enrollment ? [enrollment, { ...enrollment, id: 24, courseId: 99 }] : [];
        break;
      // M3: the courses the learner may study (content-service's own copy of the enrolments)
      case 'get /content/my-courses':
        data =
          enrollment && enrollment.status !== 'UNENROLLED'
            ? [{ courseId: '42', percentComplete: 0 }]
            : [];
        break;
      case 'post /courses/42/enrollments':
        enrollment = {
          id: 23,
          courseId: 42,
          learnerId: '00000000-0000-4000-8000-000000000008',
          lastEnrolledAt: '2026-12-05T00:00:00Z',
          status: 'ENROLLED',
        };
        data = enrollment;
        break;
      case 'delete /enrollments/23':
        enrollment = {
          id: 23,
          courseId: 42,
          learnerId: '00000000-0000-4000-8000-000000000008',
          lastEnrolledAt: '2026-12-05T00:00:00Z',
          status: 'UNENROLLED',
        };
        data = enrollment;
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
      case 'get /courses/42/assessments':
        data = [{ id: 11, title: 'Java basics quiz', description: 'One question' }];
        break;
      case 'get /assessments/11/attempts':
        data = [];
        break;
      case 'get /assessments/11':
        data = {
          id: 11,
          title: 'Java basics quiz',
          questions: [
            {
              id: 12,
              prompt: 'What is Java?',
              optionA: 'A language',
              optionB: 'A browser',
              optionC: 'A folder',
              optionD: 'An image',
            },
          ],
        };
        break;
      case 'post /assessments/11/attempts':
        expect(JSON.parse(config.data)).toEqual({
          answers: [{ questionId: 12, selectedOption: 'A' }],
        });
        data = { scorePoints: 1, maximumPoints: 1 };
        break;
      default:
        throw new Error(`Unexpected request ${path}`);
    }
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
});

afterEach(() => {
  apiClient.defaults.adapter = adapter;
  jest.restoreAllMocks();
});

test('learner enrolls from the catalogue details and can complete a lesson and an assessment', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  open('/courses/42');

  expect(await screen.findByText('Enrol in this course to see its lessons.')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: 'Enroll in course' }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
  expect(enrollment).toMatchObject({ courseId: 42, status: 'ENROLLED' });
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

test('learner can unenroll and is then blocked from the live learning page', async () => {
  signIn('LEARNER', '00000000-0000-4000-8000-000000000008');
  enrollment = {
    id: 23,
    courseId: 42,
    learnerId: '00000000-0000-4000-8000-000000000008',
    lastEnrolledAt: '2026-12-05T00:00:00Z',
    status: 'ENROLLED',
  };
  const page = open('/courses/42');
  expect(await screen.findByText('First lesson')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: 'Unenroll' }));
  expect(await screen.findByRole('button', { name: 'Enroll again' })).toBeVisible();
  expect(await screen.findByText('Enrol in this course to see its lessons.')).toBeVisible();
  expect(screen.queryByText('First lesson')).not.toBeInTheDocument();
  page.unmount();

  open('/courses/42/learn');
  expect(await screen.findByRole('heading', { name: 'Enrolment required' })).toBeVisible();
});
