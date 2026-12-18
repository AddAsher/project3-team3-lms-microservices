import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LessonViewer } from './LessonViewer';
import { mockModules } from '../../../mocks/contentMocks';

const variables = mockModules[0].lessons[0]; // VIDEO, 10 min, required
const loops = mockModules[0].lessons[1]; // ARTICLE
const extraPractice = mockModules[0].lessons[2]; // LINK, optional, no duration or description
const inheritance = mockModules[1].lessons[1]; // PDF

describe('LessonViewer', () => {
  test('asks the learner to pick a lesson when none is selected', () => {
    render(<LessonViewer />);
    expect(screen.getByText('Select a lesson to start')).toBeInTheDocument();
  });

  test('shows the lesson details', () => {
    render(<LessonViewer lesson={variables} />);
    expect(screen.getByRole('heading', { name: 'Variables' })).toBeInTheDocument();
    expect(screen.getByText('VIDEO · 10 min · Required')).toBeInTheDocument();
    expect(screen.getByText('Declaring and using variables')).toBeInTheDocument();
  });

  test('links to the resource in a new tab', () => {
    render(<LessonViewer lesson={variables} />);
    const link = screen.getByRole('link', { name: /Watch video/ });
    expect(link).toHaveAttribute('href', 'https://example.com/variables');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test.each([
    [variables, 'Watch video'],
    [loops, 'Read article'],
    [inheritance, 'Open PDF'],
    [extraPractice, 'Open link'],
  ])('uses the right link label for each lesson type', (lesson, label) => {
    render(<LessonViewer lesson={lesson} />);
    expect(screen.getByRole('link', { name: new RegExp(label) })).toBeInTheDocument();
  });

  test('marks optional lessons and leaves out missing details', () => {
    render(<LessonViewer lesson={extraPractice} />);
    expect(screen.getByText('LINK · Optional')).toBeInTheDocument();
  });

  test('offers "Mark as complete" and calls onComplete when clicked', async () => {
    const onComplete = jest.fn();
    render(<LessonViewer lesson={loops} onComplete={onComplete} />);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(loops);
  });

  test('clicking "Mark as complete" without an onComplete does nothing', async () => {
    render(<LessonViewer lesson={loops} />);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    expect(screen.getByRole('button', { name: 'Mark as complete' })).toBeInTheDocument();
  });

  test('shows "Completed" instead of the button for a finished lesson', () => {
    render(<LessonViewer lesson={variables} completed />);
    expect(screen.getByText('✓ Completed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as complete' })).not.toBeInTheDocument();
  });
});
