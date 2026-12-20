import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LessonItem } from './LessonItem';
import { mockModules } from '../../../mocks/contentMocks';

const variables = mockModules[0].lessons[0]; // VIDEO, 10 min
const extraPractice = mockModules[0].lessons[2]; // LINK, no duration

describe('LessonItem', () => {
  test('shows the title, type and duration', () => {
    render(<LessonItem lesson={variables} onSelect={() => {}} />);
    expect(screen.getByText('Variables')).toBeInTheDocument();
    expect(screen.getByText('VIDEO')).toBeInTheDocument();
    expect(screen.getByText('10 min')).toBeInTheDocument();
  });

  test('calls onSelect with the lesson id when clicked', async () => {
    const onSelect = jest.fn();
    render(<LessonItem lesson={variables} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button'));
    expect(onSelect).toHaveBeenCalledWith('101');
  });

  test('hides the duration when the lesson has none', () => {
    render(<LessonItem lesson={extraPractice} onSelect={() => {}} />);
    expect(screen.queryByText(/min/)).not.toBeInTheDocument();
  });

  test('shows a check mark when completed', () => {
    render(<LessonItem lesson={variables} onSelect={() => {}} completed />);
    expect(screen.getByText('✓')).toBeInTheDocument();
  });

  test('shows no check mark by default', () => {
    render(<LessonItem lesson={variables} onSelect={() => {}} />);
    expect(screen.queryByText('✓')).not.toBeInTheDocument();
  });
});
