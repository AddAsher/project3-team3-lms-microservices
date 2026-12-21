import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CoursesPage from './CoursesPage';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession } from '../../../test-utils/session';

import { getPublishedCourseById } from '../../../services/courseCatalogue';
import { changeCourseStatus, getDraftCourses } from '../../../services/courseStorage';

afterEach(clearSession);

test('renders published courses in the catalogue', async () => {
  render(
    <AuthProvider>
      <MemoryRouter>
        <CoursesPage />
      </MemoryRouter>
    </AuthProvider>,
  );
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Explore Courses' }),
  ).toBeInTheDocument();
  expect(await screen.findByText('Java Fundamentals')).toBeInTheDocument();
  expect(await screen.findByText('React Development')).toBeInTheDocument();
  expect(screen.queryByText('Advanced Spring Boot')).not.toBeInTheDocument();
});

test('recovers from malformed draft storage', () => {
  localStorage.setItem('lms-m2-demo-drafts', 'not json');
  expect(getDraftCourses()).toEqual([]);
});

test('keeps published records visible without a trainer display name', () => {
  localStorage.setItem(
    'lms-m2-demo-drafts',
    JSON.stringify([
      { id: 1000, title: 'Unnamed trainer course', status: 'PUBLISHED', trainerName: '' },
    ]),
  );
  expect(getPublishedCourseById(1000)).toMatchObject({ trainer: 'Not assigned' });
});

test('leaves a draft unpublished if required course information is missing', () => {
  localStorage.setItem(
    'lms-m2-demo-drafts',
    JSON.stringify([
      {
        id: 1000,
        title: 'Incomplete course',
        category: 'Programming',
        summary: '',
        trainerId: 't',
        status: 'DRAFT',
      },
    ]),
  );
  expect(changeCourseStatus(1000, 'PUBLISHED')).toBe(false);
  expect(getDraftCourses()[0].status).toBe('DRAFT');
});
