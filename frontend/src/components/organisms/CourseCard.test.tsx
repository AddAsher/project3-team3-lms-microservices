import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockCourses } from '../../mocks/mockCourses';
import CourseCard from './CourseCard';

test('shows the course summary and passes the selected course to the details action', async () => {
  const course = mockCourses[0];
  const onViewDetails = jest.fn();
  render(<CourseCard course={course} onViewDetails={onViewDetails} />);

  expect(screen.getByRole('heading', { name: course.title })).toBeVisible();
  expect(screen.getByText(course.summary)).toBeVisible();
  expect(screen.getByText(`Trainer: ${course.trainer}`)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'View Details' }));
  expect(onViewDetails).toHaveBeenCalledWith(course);
});
