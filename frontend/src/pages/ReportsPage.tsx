import { useEffect, useState } from 'react';
import { Alert, Button, Card, Spinner } from '../components/atoms';
import { reportApi } from '../services/api';
import type { DashboardSummary } from '../services/api';

const metrics: { key: keyof DashboardSummary; label: string; percent?: boolean }[] = [
  { key: 'totalCourses', label: 'Total courses' },
  { key: 'totalLearningContent', label: 'Total learning content' },
  { key: 'totalEnrollments', label: 'Total enrollments' },
  { key: 'completedCourses', label: 'Completed courses' },
  { key: 'activeLearners', label: 'Active learners' },
  { key: 'courseCompletionRate', label: 'Course completion rate', percent: true },
];

export default function ReportsPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    reportApi
      .summary()
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const hasMetrics = summary && Object.values(summary).some((value) => value !== null);

  return (
    <section aria-labelledby="reports-heading" className="space-y-6">
      <header className="space-y-2">
        <h1 id="reports-heading" className="text-2xl font-semibold text-gray-900">
          Reports dashboard
        </h1>
        <p className="text-gray-600">Summary metrics from LMS course and learner activity.</p>
      </header>

      {loading ? (
        <Card>
          <Spinner label="Loading reports..." />
        </Card>
      ) : error ? (
        <div className="space-y-3">
          <Alert variant="error">Could not load reports. Check your backend connection.</Alert>
          <Button
            variant="secondary"
            onClick={() => {
              setError(false);
              setLoading(true);
              setAttempt((current) => current + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : summary ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {metrics.map(({ key, label, percent }) => {
              const value = summary[key];
              return (
                <Card key={key}>
                  <p className="text-sm text-gray-600">{label}</p>
                  <p className="mt-2 text-2xl font-semibold text-gray-900">
                    {value === null ? 'Unavailable' : `${value}${percent ? '%' : ''}`}
                  </p>
                </Card>
              );
            })}
          </div>
          {!hasMetrics && (
            <Alert variant="info">
              Reporting data is not available yet. The Course, Learning Content, Enrollment, and
              Completion modules must provide their metrics.
            </Alert>
          )}
        </>
      ) : (
        <Alert variant="info">Reporting data is not available yet.</Alert>
      )}
    </section>
  );
}
