import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ModuleEditor } from './ModuleEditor';
import { mockModules } from '../../../mocks/contentMocks';

const javaBasics = mockModules[0]; // Variables, Loops, Extra practice

describe('ModuleEditor', () => {
  test('shows the module title and its lessons in order', () => {
    const reversed = { ...javaBasics, lessons: [...javaBasics.lessons].reverse() };
    render(<ModuleEditor module={reversed} onChange={jest.fn()} />);
    expect(screen.getByRole('heading', { name: 'Java Basics' })).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Variables');
    expect(rows[2]).toHaveTextContent('Extra practice');
  });

  test('greys out ▲ on the first lesson and ▼ on the last', () => {
    render(<ModuleEditor module={javaBasics} onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Move Variables up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Extra practice down' })).toBeDisabled();
  });

  test('hands up the module with the lesson moved up', async () => {
    const onChange = jest.fn();
    render(<ModuleEditor module={javaBasics} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Move Loops up' }));

    const updated = onChange.mock.calls[0][0];
    expect(updated.lessons.map((l: { title: string }) => l.title)).toEqual([
      'Loops',
      'Variables',
      'Extra practice',
    ]);
    expect(updated.lessons.map((l: { position: number }) => l.position)).toEqual([1, 2, 3]);
  });

  test('hands up the module with the lesson moved down', async () => {
    const onChange = jest.fn();
    render(<ModuleEditor module={javaBasics} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Move Variables down' }));

    const updated = onChange.mock.calls[0][0];
    expect(updated.lessons[0].title).toBe('Loops');
  });

  test('adds a new lesson at the end of the module', async () => {
    const onChange = jest.fn();
    render(<ModuleEditor module={javaBasics} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Arrays');
    await userEvent.type(screen.getByLabelText('URL'), 'https://example.com/arrays');
    await userEvent.click(screen.getByRole('button', { name: 'Save lesson' }));

    const updated = onChange.mock.calls[0][0];
    expect(updated.lessons).toHaveLength(4);
    expect(updated.lessons[3]).toEqual(
      expect.objectContaining({
        title: 'Arrays',
        id: expect.stringMatching(/^new-/),
        moduleId: '1',
        position: 4,
      }),
    );
  });

  test('gives the first lesson of an empty module a temporary id and position 1', async () => {
    const onChange = jest.fn();
    render(<ModuleEditor module={{ ...javaBasics, lessons: [] }} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Arrays');
    await userEvent.type(screen.getByLabelText('URL'), 'https://example.com/arrays');
    await userEvent.click(screen.getByRole('button', { name: 'Save lesson' }));
    expect(onChange.mock.calls[0][0].lessons[0]).toEqual(
      expect.objectContaining({ id: expect.stringMatching(/^new-/), position: 1 }),
    );
  });

  test('says so when the module has no lessons', () => {
    render(<ModuleEditor module={{ ...javaBasics, lessons: [] }} onChange={jest.fn()} />);
    expect(screen.getByText('No lessons yet')).toBeInTheDocument();
  });
});
