import { render, screen } from '@testing-library/react';
import CourseCurriculumPlaceholder from './CourseCurriculumPlaceholder';

test('renders modules in teaching order with their lesson counts', () => {
  render(
    <CourseCurriculumPlaceholder
      courseId={7}
      courseTitle="Java"
      curriculum={{
        courseId: 7,
        modules: [
          { id: 2, title: 'Collections', order: 2, lessons: [] },
          { id: 1, title: 'Variables', order: 1, lessons: [{ id: 3, title: 'Types', order: 1 }] },
        ],
      }}
    />,
  );
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Variables (1 lessons)',
    'Collections (0 lessons)',
  ]);
});
