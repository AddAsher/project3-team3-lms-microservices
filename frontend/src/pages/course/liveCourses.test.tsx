import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { getCourseContent } from '../../services/contentService';
import {
  CourseDetailsRoute,
  CreateCourseRoute,
  EditCourseRoute,
  TrainerCoursesRoute,
} from './courseRouteElements';
import CoursesPage from './CoursesPage/CoursesPage';

jest.mock('../../services/env', () => ({
  API_BASE_URL: 'http://localhost:8080',
  MOCK_COURSE: false,
}));
jest.mock('../../context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../services/contentService', () => ({ getCourseContent: jest.fn() }));

const course = {
  id: '00000000-0000-4000-8100-000000000001',
  title: 'Java Fundamentals',
  description: 'Build an inventory tracker.',
  level: 'BEGINNER',
  categoryId: '10000000-0000-4000-8000-000000000001',
  status: 'PUBLISHED',
};
const adapter = apiClient.defaults.adapter;

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/courses/create" element={<CreateCourseRoute />} />
        <Route path="/courses/:courseId" element={<CourseDetailsRoute />} />
        <Route path="/trainer/courses" element={<TrainerCoursesRoute />} />
        <Route path="/trainer/courses/:courseId/edit" element={<EditCourseRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  jest.mocked(getCourseContent).mockResolvedValue([]);
  jest.mocked(useAuth).mockReturnValue({
    user: null,
    isAuthenticated: true,
    login: jest.fn(),
    logout: jest.fn(),
    hasRole: jest.fn(),
    updateUser: jest.fn(),
    isInitializing: false,
    sessionExpired: false,
  });
});
afterEach(() => {
  apiClient.defaults.adapter = adapter;
  jest.restoreAllMocks();
});

test('learner searches the paginated catalogue with a category and level and opens a UUID course', async () => {
  const user = userEvent.setup();
  const get = jest.spyOn(apiClient, 'get').mockImplementation(async (path: string) => ({
    data: path.startsWith('/courses?')
      ? { content: [course], totalPages: 2, page: path.includes('page=1') ? 1 : 0 }
      : course,
  }));
  open('/courses');
  await screen.findByRole('link', { name: course.title });
  await user.type(screen.getByLabelText('Search courses'), 'Java');
  await user.selectOptions(screen.getByLabelText('Category'), course.categoryId);
  await user.selectOptions(screen.getByLabelText('Level'), 'BEGINNER');
  await waitFor(() =>
    expect(get).toHaveBeenLastCalledWith(
      '/courses?q=Java&level=BEGINNER&page=0&size=12&categoryId=' + course.categoryId,
      expect.anything(),
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() =>
    expect(get).toHaveBeenLastCalledWith(expect.stringContaining('page=1'), expect.anything()),
  );
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  await waitFor(() =>
    expect(get).toHaveBeenLastCalledWith(expect.stringContaining('page=0'), expect.anything()),
  );
  await user.click(await screen.findByRole('link', { name: course.title }));
  expect(await screen.findByRole('heading', { name: course.title })).toBeInTheDocument();
  expect(get).toHaveBeenLastCalledWith('/courses/' + course.id, expect.anything());
  expect(getCourseContent).toHaveBeenCalledWith(course.id);
  expect(await screen.findByText(course.title + ' has no modules yet.')).toBeInTheDocument();
});

test('trainer creates, edits, publishes, and archives a course with the P3 contract', async () => {
  const user = userEvent.setup();
  let draft = { ...course, status: 'DRAFT' };
  jest.spyOn(apiClient, 'get').mockImplementation(async (path: string) => ({
    data: path.startsWith('/courses/manage?')
      ? { content: [draft], page: 0, totalPages: 1 }
      : draft,
  }));
  const post = jest.spyOn(apiClient, 'post').mockResolvedValue({});
  const put = jest.spyOn(apiClient, 'put').mockImplementation(async (_path, body) => {
    draft = { ...draft, ...(body as Partial<typeof draft>) };
    return { data: draft };
  });
  const patch = jest.spyOn(apiClient, 'patch').mockImplementation(async (path: string) => {
    draft = { ...draft, status: path.endsWith('/publish') ? 'PUBLISHED' : 'ARCHIVED' };
    return { data: draft };
  });
  open('/courses/create');
  await user.type(screen.getByLabelText('Course Title'), course.title);
  await user.type(screen.getByLabelText('Full Description'), course.description);
  await user.click(screen.getByRole('button', { name: 'Save Draft' }));
  expect(post).toHaveBeenCalledWith('/courses', {
    title: course.title,
    description: course.description,
    level: 'BEGINNER',
    categoryId: null,
  });
  await user.click(await screen.findByRole('link', { name: 'Edit ' + course.title }));
  await user.selectOptions(await screen.findByLabelText('Level'), 'ADVANCED');
  await user.click(screen.getByRole('button', { name: 'Save Draft' }));
  expect(put).toHaveBeenCalledWith(
    '/courses/' + course.id,
    expect.objectContaining({ level: 'ADVANCED' }),
  );
  await user.click(await screen.findByRole('button', { name: 'Publish ' + course.title }));
  await user.click(await screen.findByRole('button', { name: 'Archive ' + course.title }));
  expect(patch).toHaveBeenNthCalledWith(1, '/courses/' + course.id + '/publish');
  expect(patch).toHaveBeenNthCalledWith(2, '/courses/' + course.id + '/archive');
  expect(await screen.findByText('ARCHIVED · ADVANCED')).toBeInTheDocument();
});

test('learner can return after a course detail request fails', async () => {
  jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('Course not found'));
  open('/courses/' + course.id);
  expect(await screen.findByRole('alert')).toHaveTextContent('Course could not be loaded.');
  expect(screen.getByRole('link', { name: 'Back to Courses' })).toHaveAttribute('href', '/courses');
});

test('learner sees an empty result for an unmatched search', async () => {
  jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { content: [], totalPages: 0, page: 0 } });
  open('/courses');
  expect(await screen.findByText('No courses found.')).toBeInTheDocument();
});

test('trainer cannot edit a published course', async () => {
  jest.spyOn(apiClient, 'get').mockResolvedValue({ data: course });
  open('/trainer/courses/' + course.id + '/edit');
  expect(await screen.findByRole('alert')).toHaveTextContent('Only draft courses can be edited.');
});

test('trainer sees a failed transition and can retry it', async () => {
  const user = userEvent.setup();
  jest.spyOn(apiClient, 'get').mockResolvedValue({
    data: { content: [course], page: 0, totalPages: 1 },
  });
  jest
    .spyOn(apiClient, 'patch')
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ data: { ...course, status: 'ARCHIVED' } });
  open('/trainer/courses');
  const archive = await screen.findByRole('button', { name: 'Archive ' + course.title });
  await user.click(archive);
  expect(await screen.findByRole('alert')).toHaveTextContent('Course status could not be changed.');
  await user.click(archive);
  expect(await screen.findByText('ARCHIVED · BEGINNER')).toBeInTheDocument();
});

test('trainer keeps an existing category outside the demo list and sees a save error', async () => {
  const user = userEvent.setup();
  const categoryId = '00000000-0000-4000-8000-000000000099';
  jest
    .spyOn(apiClient, 'get')
    .mockResolvedValue({ data: { ...course, categoryId, status: 'DRAFT' } });
  jest.spyOn(apiClient, 'put').mockRejectedValue(new Error('Unavailable'));
  open('/trainer/courses/' + course.id + '/edit');
  expect(await screen.findByLabelText('Category')).toHaveValue(categoryId);
  await user.click(screen.getByRole('button', { name: 'Save Draft' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Course could not be saved.');
});

test.each(['/courses', '/trainer/courses', '/trainer/courses/' + course.id + '/edit'])(
  'shows a load failure on %s',
  async (path) => {
    jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('Offline'));
    open(path);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/);
  },
);

test('shows an empty trainer catalogue', async () => {
  jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { content: [], page: 0, totalPages: 0 } });
  open('/trainer/courses');
  expect(await screen.findByText('No courses found.')).toBeInTheDocument();
});

test.each(['success', 'failure'])(
  'ignores stale catalogue request %s after a filter change',
  async (outcome) => {
    const user = userEvent.setup();
    let resolveStale!: (value: unknown) => void;
    let rejectStale!: (error: Error) => void;
    const stale = new Promise((resolve, reject) => {
      resolveStale = resolve;
      rejectStale = reject;
    });
    jest
      .spyOn(apiClient, 'get')
      .mockImplementationOnce(() => stale)
      .mockResolvedValue({
        data: { content: [course], page: 0, totalPages: 1 },
      });
    open('/courses');
    await user.selectOptions(screen.getByLabelText('Level'), 'BEGINNER');
    await screen.findByRole('link', { name: course.title });
    await act(async () => {
      if (outcome === 'success') {
        resolveStale({ data: { content: [], page: 0, totalPages: 0 } });
      } else {
        rejectStale(new Error('Superseded request'));
      }
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: course.title })).toBeInTheDocument();
  },
);
