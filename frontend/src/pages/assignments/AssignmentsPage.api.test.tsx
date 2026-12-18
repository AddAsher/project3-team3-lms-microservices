jest.mock('../../services/env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000003', roles: ['TRAINER'] } }),
}));

import { fireEvent, render, screen } from '@testing-library/react';
import { apiClient } from '../../api/client';
import { assignmentService } from '../../services/assignmentService';
import AssignmentsPage from './AssignmentsPage';

describe('AssignmentsPage with the M4 API', () => {
  afterEach(() => jest.restoreAllMocks());

  test('loads UUID courses and assessment data from the supported endpoints', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: { content: [{ id: courseId, title: 'Java Fundamentals' }] } })
      .mockResolvedValueOnce({ data: [] });
    const listQuestionBank = jest.spyOn(assignmentService, 'listQuestionBank');

    render(<AssignmentsPage />);

    expect(await screen.findByLabelText('Course')).toHaveValue(courseId);
    expect(
      await screen.findByRole('heading', { name: 'Assessment drafts and published assessments' }),
    ).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/courses/manage', { params: { page: 0, size: 100 } });
    expect(get).toHaveBeenCalledWith(`/courses/${courseId}/assessments`);
    expect(listQuestionBank).not.toHaveBeenCalled();
  });

  test('shows an API error when trainer-managed courses cannot be loaded', async () => {
    jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('offline'));

    render(<AssignmentsPage />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('You do not have a course to manage yet.')).toBeInTheDocument();
  });

  test('creates a draft, adds a question, and publishes it using M4 endpoints', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    const draft = {
      id: assessmentId,
      courseId,
      title: 'Java quiz',
      status: 'DRAFT',
      passMark: 75,
      attemptLimit: 2,
    };
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: { content: [{ id: courseId, title: 'Java Fundamentals' }] } })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: draft });
    const post = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: draft })
      .mockResolvedValueOnce({
        data: {
          id: questionId,
          assessmentId,
          position: 1,
          prompt: 'What is Java?',
          type: 'SINGLE_CHOICE',
          options: ['Language', 'Number', 'Animal', 'Color'],
          correctAnswers: [0],
          source: 'MANUAL',
          status: 'APPROVED',
        },
      });
    const patch = jest
      .spyOn(apiClient, 'patch')
      .mockResolvedValueOnce({ data: { ...draft, status: 'PUBLISHED' } });

    render(<AssignmentsPage />);
    await screen.findByLabelText('Course');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Java quiz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await screen.findByText('Assessment draft created. Add questions before publishing.');

    fireEvent.change(screen.getByLabelText('Question text'), {
      target: { value: 'What is Java?' },
    });
    for (const [label, value] of [
      ['Option A', 'Language'],
      ['Option B', 'Number'],
      ['Option C', 'Animal'],
      ['Option D', 'Color'],
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Add question' }));
    await screen.findByText('Question added to the draft.');
    fireEvent.click(screen.getByRole('button', { name: 'Publish assessment' }));
    await screen.findByText('Assessment published.');

    expect(get).toHaveBeenCalledWith(`/courses/${courseId}/assessments`);
    expect(post).toHaveBeenNthCalledWith(1, `/courses/${courseId}/assessments`, {
      title: 'Java quiz',
      attemptLimit: 1,
      questionIds: [],
    });
    expect(post).toHaveBeenNthCalledWith(2, `/assessments/${assessmentId}/questions`, {
      prompt: 'What is Java?',
      options: ['Language', 'Number', 'Animal', 'Color'],
      correctAnswers: [0],
      type: 'SINGLE_CHOICE',
    });
    expect(patch).toHaveBeenCalledWith(`/assessments/${assessmentId}/publish`);
  });
});
