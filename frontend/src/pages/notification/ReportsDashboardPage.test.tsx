import { fireEvent, render, screen } from '@testing-library/react';
import ReportsDashboardPage from './ReportsDashboardPage';
import { reportApi } from '../../services/api';
import type { DashboardSummary } from '../../services/api';

jest.mock('../../services/api', () => ({
  notificationApi: { list: jest.fn(), markRead: jest.fn() },
  reportApi: { summary: jest.fn() },
}));

const unavailableSummary: DashboardSummary = {
  totalCourses: null,
  totalLearningContent: null,
  totalEnrollments: null,
  completedCourses: null,
  activeLearners: null,
  courseCompletionRate: null,
};

beforeEach(() => {
  jest.clearAllMocks();
});

test('loads real report metrics and labels unavailable data', async () => {
  jest.mocked(reportApi.summary).mockResolvedValue({
    ...unavailableSummary,
    totalCourses: 4,
    totalEnrollments: 12,
    courseCompletionRate: 50,
  });

  render(<ReportsDashboardPage />);

  expect(await screen.findByRole('heading', { name: 'Reports dashboard' })).toBeInTheDocument();
  expect(await screen.findByText('4')).toBeInTheDocument();
  expect(screen.getByText('12')).toBeInTheDocument();
  expect(screen.getByText('50%')).toBeInTheDocument();
  expect(screen.getAllByText('Unavailable')).toHaveLength(3);
});

test('shows a clear empty state when the backend has no report metrics', async () => {
  jest.mocked(reportApi.summary).mockResolvedValue(unavailableSummary);

  render(<ReportsDashboardPage />);

  expect(await screen.findByText(/Reporting data is not available yet/)).toBeInTheDocument();
  expect(screen.getAllByText('Unavailable')).toHaveLength(6);
});

test('allows retrying after report loading fails', async () => {
  jest.mocked(reportApi.summary)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(unavailableSummary);

  render(<ReportsDashboardPage />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load reports. Check your backend connection.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

  expect(await screen.findByText(/Reporting data is not available yet/)).toBeInTheDocument();
  expect(reportApi.summary).toHaveBeenCalledTimes(2);
});
