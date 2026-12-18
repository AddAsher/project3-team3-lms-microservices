import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LessonForm } from './LessonForm';

const save = () => userEvent.click(screen.getByRole('button', { name: 'Save lesson' }));

describe('LessonForm', () => {
  test('shows every field', () => {
    render(<LessonForm onSubmit={jest.fn()} />);
    for (const label of ['Title', 'Lesson type', 'URL', 'Duration (minutes)', 'Description', 'Required']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  test('sends the new lesson when everything is filled in correctly', async () => {
    const onSubmit = jest.fn();
    render(<LessonForm onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Arrays');
    await userEvent.selectOptions(screen.getByLabelText('Lesson type'), 'ARTICLE');
    await userEvent.type(screen.getByLabelText('URL'), 'https://example.com/arrays');
    await userEvent.type(screen.getByLabelText('Duration (minutes)'), '15');
    await userEvent.type(screen.getByLabelText('Description'), 'Storing many values');
    await userEvent.click(screen.getByLabelText('Required')); // untick it
    await save();

    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Arrays',
      lessonType: 'ARTICLE',
      resourceUrl: 'https://example.com/arrays',
      durationMinutes: 15,
      description: 'Storing many values',
      required: false,
    });
  });

  test('leaves out duration and description when they are empty', async () => {
    const onSubmit = jest.fn();
    render(<LessonForm onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Arrays');
    await userEvent.type(screen.getByLabelText('URL'), 'https://example.com/arrays');
    await save();

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ durationMinutes: undefined, description: undefined, required: true }),
    );
  });

  test('clears the form after saving', async () => {
    render(<LessonForm onSubmit={jest.fn()} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Arrays');
    await userEvent.type(screen.getByLabelText('URL'), 'https://example.com/arrays');
    await save();
    expect(screen.getByLabelText('Title')).toHaveValue('');
  });

  test('shows warnings and does not save when fields are wrong', async () => {
    const onSubmit = jest.fn();
    render(<LessonForm onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText('URL'), 'javascript:alert(1)');
    await save();

    expect(screen.getByText('Title is required')).toBeInTheDocument();
    expect(screen.getByText('URL must start with http:// or https://')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
