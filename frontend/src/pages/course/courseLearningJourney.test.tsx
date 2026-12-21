// The learner's journey across M2, M3 and M4 with every module on its real API: the axios adapter
// answers with the P3 shapes (UUID ids, a paged catalogue, saga enrolments), typed from the contracts.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { createApiError } from '../../api/errors';
import { apiClient } from '../../api/client';
import type { components as content } from '../../api/types/content-service';
import type { components as courses } from '../../api/types/course-service';
import type { components as enrolments } from '../../api/types/enrolment-assessment-service';
import type { Role } from '../../types/auth';
import { makeUser } from '../../test-utils/session';
import { CourseDetailsRoute } from './courseRouteElements';
import CoursesPage from './CoursesPage/CoursesPage';
import { LearnerCoursePage } from '../content/LearnerCoursePage';
import EnrollmentsPage from '../enrollments/EnrollmentsPage';
import AssignmentsPage from '../assignments/AssignmentsPage';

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

type Enrolment = enrolments['schemas']['Enrolment'];

const LEARNER_ID = '00000000-0000-4000-8000-000000000008';
const COURSE_ID = '00000000-0000-4000-8100-000000000042';
const ARCHIVED_COURSE_ID = '00000000-0000-4000-8100-000000000099';
const ENROLMENT_ID = '00000000-0000-4000-8200-000000000023';
const MODULE_ID = '00000000-0000-4000-8300-000000000007';
const LESSON_ID = '00000000-0000-4000-8400-000000000010';
const ASSESSMENT_ID = '00000000-0000-4000-8500-000000000011';
const QUESTION_ID = '00000000-0000-4000-8600-000000000012';

const course: courses['schemas']['Course'] = {
  id: COURSE_ID,
  title: 'Mobile Java',
  description: 'A practical course',
  level: 'BEGINNER',
  categoryId: null,
  trainerId: '00000000-0000-4000-8000-000000000003',
  status: 'PUBLISHED',
  publishedAt: '2026-12-01T00:00:00Z',
};
const assessment: enrolments['schemas']['Assessment'] = {
  id: ASSESSMENT_ID,
  courseId: COURSE_ID,
  title: 'Java basics quiz',
  status: 'PUBLISHED',
  passMark: 50,
  attemptLimit: 1,
};
const confirmedEnrolment: Enrolment = {
  id: ENROLMENT_ID,
  courseId: COURSE_ID,
  learnerId: LEARNER_ID,
  requestedAt: '2026-12-05T00:00:00Z',
  decidedAt: '2026-12-05T00:00:01Z',
  status: 'CONFIRMED',
};

const adapter = apiClient.defaults.adapter;
let enrolment: Enrolment | undefined;
let savedProgress: string[];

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
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/courses/:courseId" element={<CourseDetailsRoute />} />
        <Route path="/courses/:courseId/learn" element={<LearnerCoursePage />} />
        <Route path="/enrollments" element={<EnrollmentsPage />} />
        <Route path="/assignments" element={<AssignmentsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const isActive = () => enrolment?.status === 'CONFIRMED' || enrolment?.status === 'COMPLETED';

beforeEach(() => {
  signIn('LEARNER', LEARNER_ID);
  enrolment = undefined;
  savedProgress = [];
  apiClient.defaults.adapter = async (config) => {
    const url = config.url!.split('?')[0];
    const path = `${config.method} ${url}`;
    let data: unknown;
    switch (path) {
      // M2 course-service
      case 'get /courses':
        data = {
          content: [course],
          page: 0,
          size: 12,
          totalElements: 1,
          totalPages: 1,
        } satisfies courses['schemas']['CoursePage'];
        break;
      case `get /courses/${COURSE_ID}`:
        data = course;
        break;
      // Learners can't read an archived course.
      case `get /courses/${ARCHIVED_COURSE_ID}`:
        throw createApiError(404, 'COURSE_NOT_FOUND', 'Course not found', url);

      // M4 enrolments: the request is accepted as PENDING, then the saga decides it.
      case `post /courses/${COURSE_ID}/enrolments`:
        enrolment = { ...confirmedEnrolment, status: 'PENDING', decidedAt: null };
        data = enrolment;
        break;
      case `get /enrolments/${ENROLMENT_ID}`:
        enrolment = confirmedEnrolment;
        data = enrolment;
        break;
      case `get /courses/${COURSE_ID}/enrolments/me`:
        if (!enrolment) throw createApiError(404, 'NOT_FOUND', 'No enrolment', url);
        data = enrolment;
        break;
      case 'get /enrolments/me':
        data = enrolment
          ? [
              enrolment,
              {
                ...enrolment,
                id: '00000000-0000-4000-8200-000000000024',
                courseId: ARCHIVED_COURSE_ID,
              },
            ]
          : [];
        break;
      case `delete /enrolments/${ENROLMENT_ID}`:
        enrolment = { ...confirmedEnrolment, status: 'WITHDRAWN' };
        data = enrolment;
        break;

      // M3 content-service (its own copy of the enrolments decides who may study)
      case 'get /content/my-courses':
        data = isActive()
          ? [
              {
                courseId: COURSE_ID,
                courseStatus: 'PUBLISHED',
                enrolmentStatus: 'CONFIRMED',
                requiredLessons: 1,
                completedRequiredLessons: 0,
                percentComplete: 0,
                courseCompleted: false,
              } satisfies content['schemas']['LearnerCourse'],
            ]
          : [];
        break;
      case `get /courses/${COURSE_ID}/modules`:
        if (!isActive()) {
          throw createApiError(403, 'ACTIVE_ENROLLMENT_REQUIRED', 'Enrollment required', url);
        }
        data = [
          {
            id: MODULE_ID,
            courseId: COURSE_ID,
            title: 'First module',
            position: 1,
            lessons: [
              {
                id: LESSON_ID,
                moduleId: MODULE_ID,
                title: 'First lesson',
                lessonType: 'ARTICLE',
                resourceUrl: 'https://example.com/lesson',
                position: 1,
                required: true,
              },
            ],
          } satisfies content['schemas']['Module'],
        ];
        break;
      case `get /courses/${COURSE_ID}/progress`:
        data = {
          courseId: COURSE_ID,
          learnerId: LEARNER_ID,
          completionPercent: 0,
          lessons: [],
          requiredLessons: 1,
          completedRequiredLessons: 0,
          courseCompleted: false,
        } satisfies content['schemas']['CourseProgress'];
        break;
      case `put /lessons/${LESSON_ID}/progress`: {
        const { status } = JSON.parse(config.data) as content['schemas']['ProgressRequest'];
        const completed = status === 'COMPLETED';
        savedProgress.push(status);
        data = {
          learnerId: LEARNER_ID,
          lessonId: LESSON_ID,
          status,
          course: {
            courseId: COURSE_ID,
            requiredLessons: 1,
            completedRequiredLessons: completed ? 1 : 0,
            percentComplete: completed ? 100 : 0,
            courseCompleted: completed,
          },
        } satisfies content['schemas']['ProgressUpdate'];
        break;
      }

      // M4 assessments
      case `get /courses/${COURSE_ID}/assessments`:
        data = [assessment];
        break;
      case `get /assessments/${ASSESSMENT_ID}/attempts`:
        data = [];
        break;
      case `get /assessments/${ASSESSMENT_ID}`:
        data = assessment;
        break;
      case `get /assessments/${ASSESSMENT_ID}/questions`:
        data = [
          {
            id: QUESTION_ID,
            position: 1,
            prompt: 'What is Java?',
            type: 'SINGLE_CHOICE',
            options: ['A language', 'A browser', 'A folder', 'An image'],
            points: 1,
          } satisfies enrolments['schemas']['AssessmentQuestion'],
        ];
        break;
      case `post /assessments/${ASSESSMENT_ID}/attempts`:
        expect(JSON.parse(config.data)).toEqual({
          answers: [{ questionId: QUESTION_ID, selectedOptions: [0] }],
        });
        data = {
          id: '00000000-0000-4000-8700-000000000001',
          assessmentId: ASSESSMENT_ID,
          learnerId: LEARNER_ID,
          attemptNumber: 1,
          score: 1,
          maximumScore: 1,
          passed: true,
          submittedAt: '2026-12-06T00:00:00Z',
          answers: [
            {
              questionId: QUESTION_ID,
              selectedOptions: [0],
              correctAnswers: [0],
              correct: true,
              pointsAwarded: 1,
            },
          ],
        } satisfies enrolments['schemas']['Attempt'];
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

/** From the open course details page: enrol, wait for the saga, then complete the lesson. */
async function enrolAndCompleteLesson() {
  expect(await screen.findByText('Enrol in this course to see its lessons.')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: 'Enroll in course' }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
  expect(await screen.findByText('Enrollment is awaiting confirmation.')).toBeVisible();
  // The page asks again every 1.5 s until the enrolment is decided.
  expect(await screen.findByText('First lesson', {}, { timeout: 4000 })).toBeVisible();
  expect(enrolment).toMatchObject({ courseId: COURSE_ID, status: 'CONFIRMED' });
  expect(screen.getByRole('link', { name: 'Start learning: Mobile Java' })).toBeVisible();
  await userEvent.click(await screen.findByRole('link', { name: 'Access course' }));
  expect(await screen.findByRole('heading', { name: 'First lesson' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
  expect(await screen.findByText('✓ Completed')).toBeVisible();
  expect(savedProgress.at(-1)).toBe('COMPLETED');
}

test('learner enrolls from the catalogue details and can complete a lesson and an assessment', async () => {
  open('/courses');
  await userEvent.click(await screen.findByRole('link', { name: 'Mobile Java' }));
  await enrolAndCompleteLesson();

  await userEvent.click(
    await screen.findByRole('button', { name: 'Open assessment: Java basics quiz' }),
  );
  await userEvent.click(await screen.findByRole('radio', { name: 'A. A language' }));
  await userEvent.click(screen.getByRole('button', { name: 'Submit Assessment' }));
  expect(await screen.findByText('Score: 1 / 1')).toBeVisible();
});

test('learner enrolls, completes a lesson, and takes the assessment from Assessments', async () => {
  const page = open(`/courses/${COURSE_ID}`);
  await enrolAndCompleteLesson();
  expect(screen.getByText('Course Assessments')).toBeVisible();
  page.unmount();

  open('/assignments');
  await userEvent.click(await screen.findByRole('button', { name: 'Start assessment' }));
  await userEvent.click(await screen.findByRole('radio', { name: 'A. A language' }));
  await userEvent.click(screen.getByRole('button', { name: 'Submit assessment' }));
  expect(await screen.findByText(/Score: 1 \/ 1 points/)).toBeVisible();
});

test('learner can unenroll and is then blocked from the live learning page', async () => {
  enrolment = confirmedEnrolment;
  const page = open(`/courses/${COURSE_ID}`);
  expect(await screen.findByText('First lesson')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: 'Unenroll' }));
  expect(await screen.findByRole('button', { name: 'Enroll again' })).toBeVisible();
  expect(await screen.findByText('Enrol in this course to see its lessons.')).toBeVisible();
  expect(screen.queryByText('First lesson')).not.toBeInTheDocument();
  page.unmount();

  open(`/courses/${COURSE_ID}/learn`);
  expect(await screen.findByRole('heading', { name: 'Enrolment required' })).toBeVisible();
});

test('the enrollment page links to the actual enrolled course', async () => {
  enrolment = confirmedEnrolment;
  open('/enrollments');
  expect(await screen.findByRole('link', { name: 'Access Mobile Java' })).toHaveAttribute(
    'href',
    `/courses/${COURSE_ID}/learn`,
  );
});

test('an archived course enrollment does not block assessments for published courses', async () => {
  enrolment = confirmedEnrolment;
  open('/assignments');
  expect(await screen.findByText('Java basics quiz')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a trainer sees the live course without the enrolment section', async () => {
  signIn('TRAINER', course.trainerId);
  open(`/courses/${COURSE_ID}`);
  expect(await screen.findByRole('heading', { name: 'Mobile Java' })).toBeVisible();
  expect(screen.queryByText('Course enrollment')).not.toBeInTheDocument();
});
