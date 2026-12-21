import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import CourseDetailsPage from './CourseDetailsPage';
import { mockCourses } from '../../../mocks/mockCourses';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession, signInAs } from '../../../test-utils/session';

afterEach(clearSession);

test('shows course information and the M3 curriculum', async () => {
  signInAs('LEARNER');
  render(
    <AuthProvider>
      <MemoryRouter>
        <CourseDetailsPage course={mockCourses[0]} onBack={jest.fn()} />
      </MemoryRouter>
    </AuthProvider>,
  );

  expect(screen.getByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
  expect(screen.getByText(/Model products and stock adjustments/)).toBeInTheDocument();
  expect(screen.getByText(/Define Java classes and constructors/)).toBeInTheDocument();
  expect(screen.getByText(/No prior experience required/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Course Curriculum' })).toBeInTheDocument();
  // The curriculum section now comes from M3 (CourseCurriculum).
  expect(
    await screen.findByRole('list', { name: 'Java Fundamentals modules' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Start learning: Java Fundamentals' })).toHaveAttribute(
    'href',
    '/courses/1/learn',
  );
});

test('places learner enrollment action after the course details and confirms enrollment', async () => {
  signInAs('LEARNER');
  const user = userEvent.setup();
  render(
    <AuthProvider>
      <MemoryRouter>
        <CourseDetailsPage
          course={mockCourses.find((course) => course.id === 2)!}
          onBack={jest.fn()}
          learnerId={'00000000-0000-4000-8000-000000000008'}
        />
      </MemoryRouter>
    </AuthProvider>,
  );

  const enrollButton = await screen.findByRole('button', { name: 'Enroll in course' });
  const curriculumHeading = screen.getByRole('heading', { name: 'Course Curriculum' });
  expect(curriculumHeading.compareDocumentPosition(enrollButton)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );

  await user.click(enrollButton);
  await user.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'You are enrolled in React Development.',
  );
  expect(screen.getByRole('link', { name: 'Access course' })).toHaveAttribute(
    'href',
    '/courses/2/learn',
  );
});

test('uses the summary and placeholders for optional course details', async () => {
  signInAs('LEARNER');
  const course = { ...mockCourses[0], description: '', objectives: '', prerequisites: '' };
  render(
    <AuthProvider>
      <MemoryRouter>
        <CourseDetailsPage course={course} onBack={jest.fn()} />
      </MemoryRouter>
    </AuthProvider>,
  );
  expect(screen.getAllByText(course.summary)).toHaveLength(2);
  expect(screen.getByText('Objectives not specified.')).toBeInTheDocument();
  expect(screen.getByText('No prerequisites specified.')).toBeInTheDocument();
  await screen.findByRole('list', { name: 'Java Fundamentals modules' });
});
