import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from '../../context/AuthContext';
import { assignmentService } from '../../services/assignmentService';
import { enrollmentService } from '../../services/enrollmentService';
import { clearSession, signInAs } from '../../test-utils/session';
import AssignmentsPage from './AssignmentsPage';

describe('AssignmentsPage', () => {
  afterEach(clearSession);
  afterEach(() => jest.restoreAllMocks());

  test('learners see remaining attempts and score after submission, without past attempts', async () => {
    const user = userEvent.setup();
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    expect(await screen.findByText('Highest score: 0%')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Start assessment' }));
    await user.click(screen.getByRole('button', { name: 'Back to course assessments' }));
    await user.click(screen.getByRole('button', { name: 'Start assessment' }));
    await user.click(await screen.findByRole('radio', { name: /int/ }));
    await user.click(screen.getByRole('button', { name: 'Submit assessment' }));

    expect(await screen.findByRole('heading', { name: 'Result' })).toBeInTheDocument();
    expect(screen.getByText(/Score: 2 \/ 2 points \(100%\)/)).toBeInTheDocument();
    expect(screen.getByText('Highest score: 100%')).toBeInTheDocument();
    expect(screen.getByText('Attempts remaining: 0 of 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit assessment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Past attempts' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Your answer:/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Return to course assessments' }));
    await user.click(screen.getByRole('button', { name: 'Review past attempts' }));
    expect(await screen.findByText(/Your answer: A — int/)).toBeInTheDocument();
    expect(screen.getByText(/Correct answer: A — int/)).toBeInTheDocument();
  });

  test('learners review past attempts as a separate step before starting their next attempt', async () => {
    localStorage.clear();
    const draft = await assignmentService.createAssessment(1, {
      title: 'Two-attempt quiz',
      attemptLimit: 2,
      questionIds: [101],
    });
    await assignmentService.publishAssessment(draft.id);

    const user = userEvent.setup();
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    const assessmentHeading = await screen.findByRole('heading', { name: 'Two-attempt quiz' });
    const assessmentCard = assessmentHeading.closest('article');
    expect(assessmentCard).not.toBeNull();
    if (!assessmentCard) return;
    await user.click(within(assessmentCard).getByRole('button', { name: 'Start assessment' }));
    await user.click(await screen.findByRole('radio', { name: /String/ }));
    await user.click(screen.getByRole('button', { name: 'Submit assessment' }));
    await user.click(await screen.findByRole('button', { name: 'Return to course assessments' }));

    expect(screen.queryByText(/Your answer:/)).not.toBeInTheDocument();
    const reviewButton = await screen.findByRole('button', { name: 'Review past attempts' });
    await user.click(reviewButton);
    expect(await screen.findByText(/Your answer: B — String/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start another attempt' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start another attempt' }));
    expect(
      screen.getByText('Your previous attempts are hidden while you are taking this assessment.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Your answer: B — String/)).not.toBeInTheDocument();
  });

  test('learners can switch course tabs to see assessments grouped by course', async () => {
    localStorage.clear();
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 1,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 1,
          status: 'ENROLLED',
          lastEnrolledAt: '2026-11-24T10:00:00.000Z',
        },
        {
          id: 2,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 2,
          status: 'ENROLLED',
          lastEnrolledAt: '2026-11-24T10:00:00.000Z',
        },
      ]),
    );
    const question = await assignmentService.createQuestion(2, {
      prompt: 'What is a component?',
      optionA: 'UI building block',
      optionB: 'Database',
      optionC: 'Loop',
      optionD: 'Variable',
      correctOption: 'A',
      points: 1,
    });
    const draft = await assignmentService.createAssessment(2, {
      title: 'React course check',
      attemptLimit: 1,
      questionIds: [question.id],
    });
    await assignmentService.publishAssessment(draft.id);

    signInAs('LEARNER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    expect(await screen.findByRole('tab', { name: 'Java Fundamentals' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await userEvent.click(screen.getByRole('tab', { name: 'React Development' }));
    expect(await screen.findByRole('heading', { name: 'React course check' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Java basics quiz' })).not.toBeInTheDocument();
  });

  test('trainers can add multiple questions and create a draft assessment', async () => {
    const user = userEvent.setup();
    signInAs('TRAINER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    await screen.findByRole('heading', { name: 'Manage assessments' });
    await user.type(await screen.findByLabelText('Question text'), 'What is a class?');
    await user.type(screen.getByLabelText('Option A for question 1'), 'A blueprint');
    await user.type(screen.getByLabelText('Option B for question 1'), 'A variable');
    await user.type(screen.getByLabelText('Option C for question 1'), 'A loop');
    await user.type(screen.getByLabelText('Option D for question 1'), 'A package');
    await user.click(screen.getByRole('button', { name: 'Add another question' }));
    await user.type(screen.getAllByLabelText('Question text')[1], 'What is a method?');
    await user.type(screen.getByLabelText('Option A for question 2'), 'A function');
    await user.type(screen.getByLabelText('Option B for question 2'), 'A class');
    await user.type(screen.getByLabelText('Option C for question 2'), 'A package');
    await user.type(screen.getByLabelText('Option D for question 2'), 'A type');
    await user.click(screen.getByRole('button', { name: 'Save questions' }));

    expect(await screen.findByText('2 questions added to the course bank.')).toBeInTheDocument();
    await user.click(await screen.findByLabelText(/What is a class/));
    await user.type(screen.getByLabelText('Assessment title'), 'Java terms');
    await user.clear(screen.getByLabelText('Attempts allowed'));
    await user.type(screen.getByLabelText('Attempts allowed'), '2');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));

    expect(await screen.findByText('Assessment draft created.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Java terms' })).toBeInTheDocument();
    expect(screen.getByText('Status: DRAFT; attempts allowed: 2')).toBeInTheDocument();

    await user.click(screen.getByLabelText(/What is a method/));
    await user.type(screen.getByLabelText('Assessment title'), 'Second draft');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByRole('heading', { name: 'Second draft' })).toBeInTheDocument();
    expect(screen.getAllByText('Status: DRAFT; attempts allowed: 1')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Publish Java terms' }));
    expect(await screen.findByText('Status: PUBLISHED; attempts allowed: 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Second draft' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Publish Second draft' }));
    expect(await screen.findAllByText('Status: PUBLISHED; attempts allowed: 1')).toHaveLength(2);
    expect(screen.getByText('No draft assessments.')).toBeInTheDocument();
  }, 15000);

  test('trainers review editable AI questions, save them to the bank, then create an assessment', async () => {
    const user = userEvent.setup();
    const generated = {
      prompt: 'What is a variable?',
      optionA: 'A named value',
      optionB: 'A loop',
      optionC: 'A method',
      optionD: 'A package',
      correctOption: 'C' as const,
      points: 1,
    };
    const savedQuestions = [
      { id: 901, courseId: 1, ...generated, prompt: 'Reviewed variable question' },
      {
        id: 902,
        courseId: 1,
        prompt: 'Trainer-added question',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        correctOption: 'A' as const,
        points: 1,
      },
    ];
    const createdAssessment = {
      id: 501,
      courseId: 1,
      title: 'Variables AI quiz',
      description: null,
      status: 'DRAFT' as const,
      attemptLimit: 1,
    };
    jest.spyOn(assignmentService, 'isAIDraftingAvailable').mockReturnValue(true);
    jest
      .spyOn(assignmentService, 'listAIDraftLessons')
      .mockResolvedValue([{ id: '101', title: 'Java basics' }]);
    const draftQuestions = jest
      .spyOn(assignmentService, 'draftQuestionBankQuestions')
      .mockResolvedValue([generated, { ...generated, prompt: 'What is a class?' }]);
    const saveQuestions = jest
      .spyOn(assignmentService, 'createQuestions')
      .mockResolvedValue(savedQuestions);
    const createAssessment = jest
      .spyOn(assignmentService, 'createAssessment')
      .mockResolvedValue(createdAssessment);
    signInAs('TRAINER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    await screen.findByRole('option', { name: 'Java basics' });
    await user.selectOptions(screen.getByLabelText('Lesson for AI draft'), '101');
    await user.click(screen.getByRole('button', { name: 'Create AI Draft' }));

    expect(await screen.findByText(/Review or edit them, then save them to the question bank/))
      .toBeInTheDocument();
    expect(screen.getAllByLabelText('Question text')).toHaveLength(2);
    expect(screen.getAllByLabelText('Question text')[0]).toHaveValue('What is a variable?');
    expect(screen.getAllByLabelText('Option C for question 1')[0]).toHaveValue('A method');
    expect(screen.getAllByLabelText('Correct option')[0]).toHaveValue('C');
    expect(draftQuestions).toHaveBeenCalledWith(1, '101', 5, 'Java Fundamentals');

    await user.clear(screen.getAllByLabelText('Question text')[0]);
    await user.type(screen.getAllByLabelText('Question text')[0], 'Reviewed variable question');
    await user.click(screen.getAllByRole('button', { name: 'Remove question' })[1]);
    expect(screen.getAllByLabelText('Question text')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Add another question' }));
    await user.type(screen.getAllByLabelText('Question text')[1], 'Trainer-added question');
    await user.type(screen.getByLabelText('Option A for question 2'), 'One');
    await user.type(screen.getByLabelText('Option B for question 2'), 'Two');
    await user.type(screen.getByLabelText('Option C for question 2'), 'Three');
    await user.type(screen.getByLabelText('Option D for question 2'), 'Four');
    await user.click(screen.getByRole('button', { name: 'Save questions' }));

    expect(saveQuestions).toHaveBeenCalledWith(1, [
      { ...generated, prompt: 'Reviewed variable question' },
      {
        prompt: 'Trainer-added question',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        correctOption: 'A',
        points: 1,
      },
    ]);

    await user.click(screen.getByLabelText(/Reviewed variable question/));
    await user.click(screen.getByLabelText(/Trainer-added question/));
    await user.type(screen.getByLabelText('Assessment title'), 'Variables AI quiz');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));

    expect(await screen.findByRole('heading', { name: 'Variables AI quiz' })).toBeInTheDocument();
    expect(createAssessment).toHaveBeenCalledWith(1, {
      title: 'Variables AI quiz',
      attemptLimit: 1,
      questionIds: [901, 902],
    }, 'Java Fundamentals');
  });

  test('AI drafting is clearly unavailable when the enrolment backend is mocked', async () => {
    signInAs('TRAINER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    expect(await screen.findByText('Connect to the live assessment backend to use AI drafting.'))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create AI Draft' })).toBeDisabled();
  });

  test('trainers see a learner attempt count and highest score', async () => {
    localStorage.clear();
    const draft = await assignmentService.createAssessment(1, {
      title: 'Results quiz',
      attemptLimit: 3,
      questionIds: [101],
    });
    const assessment = await assignmentService.publishAssessment(draft.id);
    await assignmentService.submitAttempt(
      assessment.id,
      [{ questionId: 101, selectedOptions: [1] }],
      '00000000-0000-4000-8000-000000000008',
    );
    await assignmentService.submitAttempt(
      assessment.id,
      [{ questionId: 101, selectedOptions: [0] }],
      '00000000-0000-4000-8000-000000000008',
    );
    await assignmentService.submitAttempt(
      assessment.id,
      [{ questionId: 101, selectedOptions: [1] }],
      '00000000-0000-4000-8000-000000000008',
    );

    const user = userEvent.setup();
    signInAs('TRAINER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    const assessmentHeading = await screen.findByRole('heading', { name: 'Results quiz' });
    const assessmentCard = assessmentHeading.closest('article');
    expect(assessmentCard).not.toBeNull();
    if (!assessmentCard) return;
    await user.click(within(assessmentCard).getByRole('button', { name: 'View results' }));

    expect(await screen.findByText('Attempts made: 3')).toBeInTheDocument();
    expect(screen.getByText('Highest score: 2/2 points (100%)')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Learner 00000000-0000-4000-8000-000000000008 (ID: 00000000-0000-4000-8000-000000000008)',
      ),
    ).toBeInTheDocument();
  });

  test('learners see loading and empty states when they have no active courses or assessments', async () => {
    let resolveEnrollments!: (
      enrollments: Awaited<ReturnType<typeof enrollmentService.listMyEnrollments>>,
    ) => void;
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockReturnValue(
      new Promise((resolve) => {
        resolveEnrollments = resolve;
      }),
    );
    signInAs('LEARNER');
    const loading = render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    await waitFor(() => expect(enrollmentService.listMyEnrollments).toHaveBeenCalled());
    expect(screen.getByRole('status')).toHaveTextContent('Loading assessments');
    resolveEnrollments([]);
    expect(await screen.findByText('No active course enrollments were found.')).toBeInTheDocument();
    loading.unmount();

    jest.restoreAllMocks();
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 1,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 1,
          status: 'ENROLLED',
          lastEnrolledAt: '2026-11-24',
        },
      ]),
    );
    localStorage.setItem(
      'lms-assignment-data',
      JSON.stringify({
        questions: [],
        assessments: [],
        attempts: [],
      }),
    );
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    expect(
      await screen.findByText('No assessments are available in this course.'),
    ).toBeInTheDocument();
  });

  test('learners receive load, open, incomplete, and submission errors', async () => {
    const user = userEvent.setup();
    signInAs('LEARNER');
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockRejectedValueOnce(new Error('offline'));
    const failedLoad = render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessments could not be loaded. Please try again.',
    );
    failedLoad.unmount();

    jest.spyOn(assignmentService, 'getAssessment').mockRejectedValueOnce(new Error('offline'));
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Start assessment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This assessment could not be opened.',
    );
    jest.restoreAllMocks();

    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Start assessment' }));
    await user.click(screen.getByRole('button', { name: 'Submit assessment' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Answer every question before submitting.');

    jest
      .spyOn(assignmentService, 'submitAttempt')
      .mockRejectedValueOnce('unexpected')
      .mockRejectedValueOnce(new Error('The attempt limit for this assessment has been reached.'));
    await user.click(screen.getByRole('radio', { name: /int/ }));
    await user.click(screen.getByRole('button', { name: 'Submit assessment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your answers could not be submitted.',
    );
    await user.click(screen.getByRole('button', { name: 'Submit assessment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The attempt limit for this assessment has been reached.',
    );
  });

  test('learners see unavailable course handling and assessments exhausted after all attempts', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 1,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 999,
          status: 'ENROLLED',
          lastEnrolledAt: '2026-11-24',
        },
      ]),
    );
    signInAs('LEARNER');
    const unavailableCourse = render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    expect(await screen.findByText('No active course enrollments were found.')).toBeInTheDocument();
    unavailableCourse.unmount();

    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 1,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 1,
          status: 'ENROLLED',
          lastEnrolledAt: '2026-11-24',
        },
      ]),
    );
    const draft = await assignmentService.createAssessment(1, {
      title: 'One-shot quiz',
      attemptLimit: 1,
      questionIds: [101],
    });
    const published = await assignmentService.publishAssessment(draft.id);
    await assignmentService.submitAttempt(
      published.id,
      [{ questionId: 101, selectedOptions: [0] }],
      '00000000-0000-4000-8000-000000000008',
    );

    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    const card = (await screen.findByRole('heading', { name: 'One-shot quiz' })).closest('article');
    expect(card).not.toBeNull();
    if (!card) return;
    expect(within(card).getByText('All allowed attempts have been used.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Review past attempts' }));
    expect(await screen.findByRole('region', { name: 'Past attempts' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start another attempt' })).not.toBeInTheDocument();
  });

  test('learners safely skip answers that no longer match assessment questions', async () => {
    localStorage.clear();
    const draft = await assignmentService.createAssessment(1, {
      title: 'Changed quiz',
      questionIds: [101],
    });
    const assessment = await assignmentService.publishAssessment(draft.id);
    await assignmentService.submitAttempt(
      assessment.id,
      [{ questionId: 101, selectedOptions: [0] }],
      '00000000-0000-4000-8000-000000000008',
    );
    const saved = JSON.parse(localStorage.getItem('lms-assignment-data') ?? '{}');
    saved.attempts[0].answers[0].questionId = 999;
    localStorage.setItem('lms-assignment-data', JSON.stringify(saved));

    const user = userEvent.setup();
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Review past attempts' }));

    expect(await screen.findByRole('heading', { name: 'Attempt 1: 100%' })).toBeInTheDocument();
    expect(screen.queryByText('Which Java type stores whole numbers?')).not.toBeInTheDocument();
  });

  test('ignores resolved assessment loads after the learner leaves the page', async () => {
    let resolveEnrollments!: (
      enrollments: Awaited<ReturnType<typeof enrollmentService.listMyEnrollments>>,
    ) => void;
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockReturnValue(
      new Promise((resolve) => {
        resolveEnrollments = resolve;
      }),
    );
    signInAs('LEARNER');
    const page = render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    await waitFor(() => expect(enrollmentService.listMyEnrollments).toHaveBeenCalled());
    page.unmount();
    await act(async () => {
      resolveEnrollments([]);
      await Promise.resolve();
    });
  });

  test('ignores assessment load errors after the learner leaves the page', async () => {
    let rejectEnrollments!: (error: Error) => void;
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockReturnValue(
      new Promise((_, reject) => {
        rejectEnrollments = reject;
      }),
    );
    signInAs('LEARNER');
    const page = render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    await waitFor(() => expect(enrollmentService.listMyEnrollments).toHaveBeenCalled());
    page.unmount();
    await act(async () => {
      rejectEnrollments(new Error('offline'));
      await Promise.resolve();
    });
  });

  test('trainers can handle empty banks and recover from question, draft, status, and results failures', async () => {
    const user = userEvent.setup();
    signInAs('TRAINER');
    localStorage.setItem(
      'lms-assignment-data',
      JSON.stringify({
        questions: [],
        assessments: [],
        attempts: [],
      }),
    );
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );
    expect(
      await screen.findByText(
        'Add at least one question to the question bank before creating an assessment.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('No draft assessments.')).toBeInTheDocument();
    expect(screen.getByText('No published assessments.')).toBeInTheDocument();
    expect(screen.getByText('No archived assessments.')).toBeInTheDocument();

    const createQuestions = jest
      .spyOn(assignmentService, 'createQuestions')
      .mockRejectedValueOnce(new Error('offline'));
    await user.type(screen.getByLabelText('Question text'), 'Question?');
    await user.type(screen.getByLabelText('Option A for question 1'), 'A');
    await user.type(screen.getByLabelText('Option B for question 1'), 'B');
    await user.type(screen.getByLabelText('Option C for question 1'), 'C');
    await user.type(screen.getByLabelText('Option D for question 1'), 'D');
    await user.click(screen.getByRole('button', { name: 'Save questions' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Question could not be saved.');
    expect(createQuestions).toHaveBeenCalled();
  });

  test('trainers can remove questions and see failures for delete, publish, and results actions', async () => {
    const user = userEvent.setup();
    signInAs('TRAINER');
    const draft = await assignmentService.createAssessment(1, {
      title: 'Manage quiz',
      questionIds: [101],
    });
    const deleteQuestion = jest
      .spyOn(assignmentService, 'deleteQuestion')
      .mockRejectedValueOnce('unexpected');
    const publish = jest
      .spyOn(assignmentService, 'publishAssessment')
      .mockRejectedValueOnce(new Error('offline'));
    jest.spyOn(assignmentService, 'listTrainerResults').mockRejectedValueOnce(new Error('offline'));
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Delete question' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Question could not be deleted.');
    expect(deleteQuestion).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: `Publish ${draft.title}` }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessment could not be published: offline',
    );
    expect(publish).toHaveBeenCalled();
    const assessmentCard = screen.getByRole('heading', { name: draft.title }).closest('article');
    expect(assessmentCard).not.toBeNull();
    if (!assessmentCard) return;
    await user.click(within(assessmentCard).getByRole('button', { name: 'View results' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessment results could not be loaded.',
    );
  });

  test('trainers can manage the question bank, validate drafts, inspect empty results, and archive quizzes', async () => {
    const user = userEvent.setup();
    signInAs('TRAINER');
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    await screen.findByRole('heading', { name: 'Manage assessments' });
    await user.type(await screen.findByLabelText('Assessment title'), 'Trainer quiz');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Select at least one question for the assessment.',
    );

    await user.type(screen.getByLabelText('Question text'), 'What is a package?');
    await user.type(screen.getByLabelText('Option A for question 1'), 'A namespace');
    await user.type(screen.getByLabelText('Option B for question 1'), 'A variable');
    await user.type(screen.getByLabelText('Option C for question 1'), 'A loop');
    await user.type(screen.getByLabelText('Option D for question 1'), 'A method');
    await user.selectOptions(screen.getByLabelText('Correct option'), 'B');
    await user.clear(screen.getByLabelText('Points'));
    await user.type(screen.getByLabelText('Points'), '3');
    await user.click(screen.getByRole('button', { name: 'Save questions' }));
    expect(await screen.findByText('1 question added to the course bank.')).toBeInTheDocument();

    const newQuestion = screen.getByLabelText(/What is a package/);
    await user.click(newQuestion);
    await user.click(newQuestion);
    await user.click(newQuestion);
    await user.click(screen.getByRole('button', { name: 'Add another question' }));
    await user.click(screen.getAllByRole('button', { name: 'Remove question' })[1]);
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByText('Assessment draft created.')).toBeInTheDocument();

    const draftCard = screen.getByRole('heading', { name: 'Trainer quiz' }).closest('article');
    expect(draftCard).not.toBeNull();
    if (!draftCard) return;
    await user.click(within(draftCard).getByRole('button', { name: 'Delete Trainer quiz' }));
    expect(await screen.findByText('Assessment draft deleted.')).toBeInTheDocument();
    const addedQuestionRow = screen.getByLabelText(/What is a package/).closest('li');
    expect(addedQuestionRow).not.toBeNull();
    if (!addedQuestionRow) return;
    await user.click(within(addedQuestionRow).getByRole('button', { name: 'Delete question' }));
    expect(await screen.findByText('Question deleted from the course bank.')).toBeInTheDocument();

    const publishedCard = screen
      .getByRole('heading', { name: 'Java basics quiz' })
      .closest('article');
    expect(publishedCard).not.toBeNull();
    if (!publishedCard) return;
    await user.click(within(publishedCard).getByRole('button', { name: 'View results' }));
    expect(await screen.findByText('No attempts have been submitted.')).toBeInTheDocument();
    await user.click(
      within(publishedCard).getByRole('button', { name: 'Archive Java basics quiz' }),
    );
    expect(await screen.findByText('Assessment archived.')).toBeInTheDocument();
    expect(screen.getByText('Status: ARCHIVED; attempts allowed: 1')).toBeInTheDocument();
    const archivedCard = screen
      .getByRole('heading', { name: 'Java basics quiz' })
      .closest('article');
    expect(archivedCard).not.toBeNull();
    if (!archivedCard) return;
    await user.click(within(archivedCard).getByRole('button', { name: 'View results' }));
    expect(await screen.findByText('No attempts have been submitted.')).toBeInTheDocument();
  });

  test('trainers can change courses and see draft creation, deletion, archive, and course-load errors', async () => {
    const user = userEvent.setup();
    signInAs('TRAINER');
    const draft = await assignmentService.createAssessment(1, {
      title: 'Failure quiz',
      questionIds: [101],
    });
    const createAssessment = jest
      .spyOn(assignmentService, 'createAssessment')
      .mockRejectedValueOnce(new Error('offline'));
    const deleteDraft = jest
      .spyOn(assignmentService, 'deleteDraft')
      .mockRejectedValueOnce('unexpected');
    jest.spyOn(assignmentService, 'archiveAssessment').mockRejectedValueOnce(new Error('offline'));
    jest
      .spyOn(assignmentService, 'listQuestionBank')
      .mockResolvedValueOnce(await assignmentService.listQuestionBank(1))
      .mockRejectedValueOnce(new Error('offline'));
    render(
      <AuthProvider>
        <AssignmentsPage />
      </AuthProvider>,
    );

    await user.click(await screen.findByRole('checkbox', { name: /Which Java type/ }));
    await user.type(screen.getByLabelText('Assessment title'), 'Cannot save');
    await user.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessment draft could not be created.',
    );
    expect(createAssessment).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: `Delete ${draft.title}` }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessment draft could not be deleted.',
    );
    expect(deleteDraft).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Archive Java basics quiz' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessment could not be archived: offline',
    );

    await user.selectOptions(screen.getByLabelText('Course'), '2');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Course assessments could not be loaded.',
    );
  });
});
