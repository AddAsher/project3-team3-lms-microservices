import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CourseOutline } from './CourseOutline';
import { mockModules } from '../../../mocks/contentMocks';

const noop = () => {};

describe('CourseOutline', () => {
  test('shows every module title and every lesson', () => {
    render(<CourseOutline modules={mockModules} onSelectLesson={noop} />);
    expect(screen.getByRole('heading', { name: 'Java Basics' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'OOP' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(5);
  });

  test('shows modules in position order even when given out of order', () => {
    const reversed = [...mockModules].reverse();
    render(<CourseOutline modules={reversed} onSelectLesson={noop} />);
    const titles = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(titles).toEqual(['Java Basics', 'OOP']);
  });

  test('shows lessons in position order even when given out of order', () => {
    const javaBasics = { ...mockModules[0], lessons: [...mockModules[0].lessons].reverse() };
    render(<CourseOutline modules={[javaBasics]} onSelectLesson={noop} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('Variables');
    expect(buttons[2]).toHaveTextContent('Extra practice');
  });

  test('calls onSelectLesson with the clicked lesson id', async () => {
    const onSelectLesson = jest.fn();
    render(<CourseOutline modules={mockModules} onSelectLesson={onSelectLesson} />);
    await userEvent.click(screen.getByRole('button', { name: /Classes/ }));
    expect(onSelectLesson).toHaveBeenCalledWith('201');
  });

  test('marks completed lessons with a check mark', () => {
    render(
      <CourseOutline modules={mockModules} onSelectLesson={noop} completedLessonIds={['101']} />,
    );
    expect(screen.getByRole('button', { name: /Variables/ })).toHaveTextContent('✓');
    expect(screen.getByRole('button', { name: /Loops/ })).not.toHaveTextContent('✓');
  });

  test('shows a message when there is no content', () => {
    render(<CourseOutline modules={[]} onSelectLesson={noop} />);
    expect(screen.getByText('No content yet')).toBeInTheDocument();
  });
});
