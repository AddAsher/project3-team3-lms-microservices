// LearnerCoursePage against the real backend (MOCK_CONTENT=false): the "Back to course details" links
// and the assessments section only appear there. Also covers leaving the page while it is loading.
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LearnerCoursePage } from './LearnerCoursePage';
import * as contentService from '../../services/contentService';
import { mockModules, mockProgress } from '../../mocks/contentMocks';

jest.mock('../../services/env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  IS_DEV: false,
  MOCK_LATENCY_MS: 0,
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));

// learner1 (id 8) is logged in.
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 8 } }) }));

// The assessments section belongs to M4; here we only check that the page shows it.
jest.mock('./CourseAssessments', () => ({
  CourseAssessments: ({ courseId }: { courseId: number | string }) => (
    <p>Assessments for course {courseId}</p>
  ),
}));

const renderPage = (courseId = '1') =>
  render(
    <MemoryRouter initialEntries={[`/courses/${courseId}/learn`]}>
      <Routes>
        <Route path="/courses/:courseId/learn" element={<LearnerCoursePage />} />
      </Routes>
    </MemoryRouter>,
  );

// A promise the test settles by hand, to leave the page while it is still loading.
const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('LearnerCoursePage with the real backend', () => {
  beforeEach(() => {
    jest.spyOn(contentService, 'isEnrolled').mockResolvedValue(true);
    jest.spyOn(contentService, 'getCourseContent').mockResolvedValue(mockModules);
    jest.spyOn(contentService, 'getLearnerProgress').mockResolvedValue(mockProgress);
    jest.spyOn(contentService, 'markLessonStarted').mockResolvedValue(mockProgress[1]);
  });

  afterEach(() => jest.restoreAllMocks());

  test('shows a link back to the course details and the course assessments', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Loops' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to course details' })).toHaveAttribute(
      'href',
      '/courses/1',
    );
    expect(screen.getByText('Assessments for course 1')).toBeInTheDocument();
  });

  test('preserves a UUID course id for M4 assessments when the content API is unavailable', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    jest
      .spyOn(contentService, 'isEnrolled')
      .mockRejectedValue(new Error('legacy list unavailable'));

    renderPage(courseId);

    expect(await screen.findByText(`Assessments for course ${courseId}`)).toBeInTheDocument();
  });

  test('links a learner who is not enrolled back to the course details', async () => {
    jest.spyOn(contentService, 'isEnrolled').mockResolvedValue(false);
    renderPage();
    expect(await screen.findByText('Enrolment required')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to course details' })).toHaveAttribute(
      'href',
      '/courses/1',
    );
  });

  test('ignores a course that finishes loading after the learner left the page', async () => {
    const enrolled = deferred<boolean>();
    jest.spyOn(contentService, 'isEnrolled').mockReturnValue(enrolled.promise);
    const { unmount } = renderPage();
    unmount();
    enrolled.resolve(true);
    await enrolled.promise;
    expect(contentService.getCourseContent).toHaveBeenCalledWith(1);
  });

  test('ignores a load that fails after the learner left the page', async () => {
    const enrolled = deferred<boolean>();
    jest.spyOn(contentService, 'isEnrolled').mockReturnValue(enrolled.promise);
    const { unmount } = renderPage();
    unmount();
    enrolled.reject(new Error('down'));
    await enrolled.promise.catch(() => undefined);
    expect(contentService.getCourseContent).not.toHaveBeenCalled();
  });
});
