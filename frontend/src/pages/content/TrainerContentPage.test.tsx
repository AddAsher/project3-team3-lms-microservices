import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TrainerContentPage } from './TrainerContentPage';
import * as contentService from '../../services/contentService';

// Opens /trainer/courses/:courseId/content.
const renderPage = (courseId = 1) =>
  render(
    <MemoryRouter initialEntries={[`/trainer/courses/${courseId}/content`]}>
      <Routes>
        <Route path="/trainer/courses/:courseId/content" element={<TrainerContentPage />} />
      </Routes>
    </MemoryRouter>,
  );

// Waits for the page to finish loading.
const renderLoaded = async () => {
  renderPage();
  await screen.findByRole('heading', { name: 'Edit course content' });
};

const moduleTitles = () =>
  screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

const moduleSection = (title: string) =>
  screen.getByRole('heading', { level: 3, name: title }).closest('section') as HTMLElement;

describe('TrainerContentPage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('shows a loading message first', async () => {
    renderPage();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Edit course content' });
  });

  test('shows an error message when loading fails', async () => {
    jest.spyOn(contentService, 'getCourseContent').mockRejectedValue(new Error('down'));
    renderPage();
    expect(
      await screen.findByText('Could not load this course. Please try again.'),
    ).toBeInTheDocument();
  });

  test('shows every module in order', async () => {
    await renderLoaded();
    expect(moduleTitles()).toEqual(['Java Basics', 'OOP']);
  });

  test('says so when the course has no modules', async () => {
    renderPage(999);
    expect(await screen.findByText('No modules yet')).toBeInTheDocument();
  });

  test('moves a module down and back up', async () => {
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Move Java Basics down' }));
    expect(moduleTitles()).toEqual(['OOP', 'Java Basics']);
    await userEvent.click(screen.getByRole('button', { name: 'Move Java Basics up' }));
    expect(moduleTitles()).toEqual(['Java Basics', 'OOP']);
  });

  test('moves a lesson inside a module', async () => {
    await renderLoaded();
    const javaBasics = moduleSection('Java Basics');
    await userEvent.click(within(javaBasics).getByRole('button', { name: 'Move Loops up' }));
    const rows = within(moduleSection('Java Basics')).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Loops');
  });

  test('adds a lesson to a module', async () => {
    await renderLoaded();
    const oop = moduleSection('OOP');
    await userEvent.type(within(oop).getByLabelText('Title'), 'Interfaces');
    await userEvent.type(within(oop).getByLabelText('URL'), 'https://example.com/interfaces');
    await userEvent.click(within(oop).getByRole('button', { name: 'Save lesson' }));
    expect(within(moduleSection('OOP')).getByText('Interfaces')).toBeInTheDocument();
  });

  test('adds a new module at the end', async () => {
    await renderLoaded();
    await userEvent.type(screen.getByLabelText('Module title'), 'Collections');
    await userEvent.click(screen.getByRole('button', { name: 'Add module' }));
    expect(moduleTitles()).toEqual(['Java Basics', 'OOP', 'Collections']);
    expect(within(moduleSection('Collections')).getByText('No lessons yet')).toBeInTheDocument();
    expect(screen.getByLabelText('Module title')).toHaveValue('');
  });

  test('needs a title to add a module', async () => {
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Add module' }));
    expect(screen.getByText('Module title is required')).toBeInTheDocument();
    expect(moduleTitles()).toEqual(['Java Basics', 'OOP']);
  });

  test('saves the modules and says so', async () => {
    const saveSpy = jest.spyOn(contentService, 'saveCourseContent');
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved!')).toBeInTheDocument();
    expect(saveSpy).toHaveBeenCalledWith(
      '1',
      expect.arrayContaining([expect.objectContaining({ title: 'OOP' })]),
    );
  });

  test('hides "Saved!" again after another change', async () => {
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Saved!');
    await userEvent.click(screen.getByRole('button', { name: 'Move Java Basics down' }));
    expect(screen.queryByText('Saved!')).not.toBeInTheDocument();
  });

  test('shows "Saving…" while saving', async () => {
    jest.spyOn(contentService, 'saveCourseContent').mockReturnValue(new Promise(() => {}));
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  });

  test('shows an error when saving fails', async () => {
    jest.spyOn(contentService, 'saveCourseContent').mockRejectedValue(new Error('down'));
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Could not save. Please try again.')).toBeInTheDocument();
  });

  test('shows the saved outline the backend sends back', async () => {
    jest
      .spyOn(contentService, 'saveCourseContent')
      .mockResolvedValue([
        { id: '50', courseId: '1', title: 'From the backend', position: 1, lessons: [] },
      ]);
    await renderLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Saved!');
    expect(moduleTitles()).toEqual(['From the backend']);
  });
});
