import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession, demoUser, signInAs } from '../../../test-utils/session';
import { getDraftCourses } from '../../../services/courseStorage';
import { identityService } from '../../../services/identityService';
import CreateCoursePage from './CreateCoursePage';

function renderCreatePage() {
  return render(
    <AuthProvider>
      <CreateCoursePage onSaved={jest.fn()} />
    </AuthProvider>,
  );
}

describe('CreateCoursePage', () => {
  beforeEach(() => {
    signInAs('TRAINER');
  });
  afterEach(clearSession);

  test('validates required fields', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Save Draft' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Please complete all required fields.');
    expect(getDraftCourses()).toHaveLength(0);
  });

  test('saves a draft using the authenticated trainer', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await screen.findByDisplayValue('Marcus Okafor');
    await user.type(screen.getByLabelText('Course Title *'), 'TypeScript Basics');
    await user.selectOptions(screen.getByLabelText('Category *'), 'Programming');
    await user.type(screen.getByLabelText('Short Summary *'), 'Learn TypeScript fundamentals.');
    await user.click(screen.getByRole('button', { name: 'Save Draft' }));

    expect(getDraftCourses()).toEqual([
      expect.objectContaining({
        title: 'TypeScript Basics',
        status: 'DRAFT',
        trainerId: demoUser('TRAINER').id,
        trainerName: 'Marcus Okafor',
      }),
    ]);
  });

  test('keeps the draft form filled if storage rejects the save', async () => {
    renderCreatePage();
    await screen.findByDisplayValue('Marcus Okafor');
    const title = screen.getByLabelText('Course Title *');
    await userEvent.type(title, 'TypeScript Basics');
    await userEvent.selectOptions(screen.getByLabelText('Category *'), 'Programming');
    await userEvent.type(screen.getByLabelText('Short Summary *'), 'Learn TypeScript.');
    const storage = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    try {
      await userEvent.click(screen.getByRole('button', { name: 'Save Draft' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to save the draft');
      expect(title).toHaveValue('TypeScript Basics');
    } finally {
      storage.mockRestore();
    }
  });
});

test('an admin assigns a course to a trainer from User Administration', async () => {
  clearSession();
  signInAs('ADMIN');
  try {
    const user = userEvent.setup();
    renderCreatePage();

    const trainer = demoUser('TRAINER');
    const name = `${trainer.firstName} ${trainer.lastName}`;
    await screen.findByRole('option', { name });
    expect(screen.queryByRole('option', { name: 'Elena Novak' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Alex Johnson' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Course Title *'), 'Administrative assignment');
    await user.selectOptions(screen.getByLabelText('Category *'), 'Programming');
    await user.type(screen.getByLabelText('Short Summary *'), 'A draft assigned by an admin.');
    await user.selectOptions(screen.getByLabelText('Assigned Trainer'), String(trainer.id));
    await user.click(screen.getByRole('button', { name: 'Save Draft' }));

    expect(getDraftCourses()).toEqual([
      expect.objectContaining({ trainerId: trainer.id, trainerName: name, status: 'DRAFT' }),
    ]);
  } finally {
    clearSession();
  }
});

test.each([
  ['empty', 'No active trainers available'],
  ['offline', 'Unable to load trainers'],
])('an admin cannot save a draft when the trainer directory is %s', async (state, message) => {
  signInAs('ADMIN');
  const list = jest.spyOn(identityService, 'listUsers');
  if (state === 'offline') {
    list.mockRejectedValue(new Error('Offline'));
  } else {
    list.mockResolvedValue({ content: [], page: 0, size: 50, totalElements: 0, totalPages: 0 });
  }
  try {
    renderCreatePage();
    expect(await screen.findByRole('option', { name: message })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Course Title *'), 'Course');
    await userEvent.selectOptions(screen.getByLabelText('Category *'), 'Programming');
    await userEvent.type(screen.getByLabelText('Short Summary *'), 'Summary');
    await userEvent.click(screen.getByRole('button', { name: 'Save Draft' }));
    expect(screen.getByText('A valid trainer assignment is required.')).toBeInTheDocument();
    expect(getDraftCourses()).toHaveLength(0);
  } finally {
    list.mockRestore();
    clearSession();
  }
});
