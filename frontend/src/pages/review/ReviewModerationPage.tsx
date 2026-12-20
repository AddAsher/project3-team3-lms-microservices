import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Badge, Button, Label } from '../../components/atoms';
import { isApiError } from '../../api/errors';
import { reviewService } from '../../services/reviewService';
import type { ModerationCourse, ReviewItem } from '../../services/reviewService';

export default function ReviewModerationPage() {
  const [courseInput, setCourseInput] = useState('');
  const [courseOptions, setCourseOptions] = useState<ModerationCourse[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [coursesError, setCoursesError] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    reviewService.listReviewedCourses()
      .then((courses) => {
        if (!cancelled) setCourseOptions(courses);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setCoursesError(isApiError(failure) ? failure.message : 'Could not load courses.');
      })
      .finally(() => {
        if (!cancelled) setCoursesLoading(false);
      });
    return () => { cancelled = true; };
  }, [refreshCount]);

  function refreshCourses() {
    setCoursesError('');
    setCoursesLoading(true);
    setRefreshCount((count) => count + 1);
  }

  const courseName = courseOptions.find((course) => course.courseId === courseId)?.courseTitle
    ?? ('Course ' + courseId);

  async function fetchPage(id: string, requestedPage: number) {
    let result = await reviewService.listForModeration(id, requestedPage);

    // After hiding the last item on a page, return to the previous page.
    if (requestedPage > 0 && result.content.length === 0) {
      result = await reviewService.listForModeration(id, requestedPage - 1);
    }

    setItems(result.content);
    setPage(result.page);
    setTotalPages(result.totalPages);
    setCourseId(id);
    setLoaded(true);
  }

  async function load(id: string, requestedPage: number) {
    setBusy(true);
    setError('');
    setMessage('');
    setConfirmId(null);
    setLoaded(false);
    setItems([]);

    try {
      await fetchPage(id, requestedPage);
    } catch (failure: unknown) {
      setError(isApiError(failure) ? failure.message : 'Could not load reviews.');
    } finally {
      setBusy(false);
    }
  }

  function handleLoad(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = courseInput.trim();

    if (!id) {
      setError('Choose a course.');
      return;
    }

    void load(id, 0);
  }

  async function moderateReview(id: string, restore: boolean) {
    if (courseId === null || busy) return;

    setBusy(true);
    setError('');
    setMessage('');
    let changed = false;

    try {
      await (restore ? reviewService.restore(id) : reviewService.hide(id));
      changed = true;
      setConfirmId(null);
      await fetchPage(courseId, page);
      setMessage(restore ? 'Review restored.' : 'Review hidden. It no longer appears in learner reviews or ratings.');
    } catch (failure: unknown) {
      if (changed) {
        setItems([]);
        setLoaded(false);
        setError('The review was updated, but refreshing failed. Load reviews again.');
      } else {
        setError(isApiError(failure) ? failure.message : 'Could not moderate the review.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 text-gray-900">
      <header>
        <h1 className="text-2xl font-semibold">Review moderation</h1>
        <p className="mt-2 text-sm text-gray-600">
          Hide inappropriate feedback. Hidden reviews remain stored for auditing and no longer
          contribute to course ratings.
        </p>
      </header>

      <form onSubmit={handleLoad} className="space-y-3">
        <Label htmlFor="moderation-course" required>
          Course
        </Label>
        <select
          id="moderation-course"
          required
          disabled={busy || coursesLoading}
          value={courseInput}
          onChange={(event) => {
            setCourseInput(event.target.value);
            setLoaded(false);
            setConfirmId(null);
            setMessage('');
            setError('');
          }}
          className="w-full rounded-md border border-gray-300 bg-white p-3"
        >
          <option value="">{coursesLoading ? 'Loading courses…' : 'Choose a course'}</option>
          {courseOptions.map((course) => (
            <option key={course.courseId} value={course.courseId}>{course.courseTitle}</option>
          ))}
        </select>
        {coursesError && <Alert variant="error">{coursesError}</Alert>}
        {!coursesLoading && !coursesError && courseOptions.length === 0 && (
          <p>No courses have reviews yet.</p>
        )}
        <div className="flex gap-3">
          <Button type="submit" disabled={busy || coursesLoading || !courseInput}>
            Load reviews
          </Button>
          <Button type="button" variant="secondary" disabled={busy || coursesLoading} onClick={refreshCourses}>
            Refresh courses
          </Button>
        </div>
      </form>

      {busy && <p role="status">Working…</p>}
      {error && <Alert variant="error">{error}</Alert>}
      {message && (
        <Alert variant="success" role="status">
          {message}
        </Alert>
      )}

      {loaded && (
        <section aria-label={`Reviews for ${courseName}`} className="space-y-4">
          <h2 className="text-lg font-semibold">{courseName}</h2>

          {items.length === 0 && <p>No reviews for this course.</p>}

          {items.map((item) => (
            <article
              key={item.id}
              className="space-y-3 rounded-lg border border-gray-200 bg-white p-5"
            >
              <p className="font-medium">{item.rating}/5 Stars</p>
              <Badge variant={item.moderationStatus === 'HIDDEN' ? 'gray' : 'green'}>{item.moderationStatus ?? 'VISIBLE'}</Badge>
              {item.completionVerified === true && (
                <Badge variant="green">Verified Completion</Badge>
              )}
              {item.whatHelpedMost && item.whatCouldImprove ? (
                <dl className="space-y-3">
                  <div>
                    <dt className="font-semibold">What helped you most?</dt>
                    <dd className="whitespace-pre-wrap break-words">{item.whatHelpedMost}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">What could be improved?</dt>
                    <dd className="whitespace-pre-wrap break-words">{item.whatCouldImprove}</dd>
                  </div>
                </dl>
              ) : (
                <p className="whitespace-pre-wrap break-words">{item.reviewText}</p>
              )}

              {confirmId === item.id ? (
                <div className="space-y-3">
                  <p>{item.moderationStatus === 'HIDDEN' ? 'Restore this review?' : 'Hide this review from learners and rating summaries?'}</p>
                  <div className="flex gap-3">
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() => void moderateReview(item.id, item.moderationStatus === 'HIDDEN')}
                    >
                      {item.moderationStatus === 'HIDDEN' ? 'Confirm restore' : 'Confirm hide'}
                    </Button>
                    <Button variant="secondary" disabled={busy} onClick={() => setConfirmId(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="danger"
                  disabled={busy}
                  aria-label={`${item.moderationStatus === 'HIDDEN' ? 'Restore' : 'Hide'} review ${item.id}`}
                  onClick={() => setConfirmId(item.id)}
                >
                  {item.moderationStatus === 'HIDDEN' ? 'Restore review' : 'Hide review'}
                </Button>
              )}
            </article>
          ))}

          {totalPages > 1 && (
            <nav aria-label="Moderation pagination" className="flex items-center justify-between">
              <Button
                variant="secondary"
                disabled={busy || page === 0}
                onClick={() => courseId !== null && void load(courseId, page - 1)}
              >
                Previous
              </Button>
              <span>
                Page {page + 1} of {totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={busy || page >= totalPages - 1}
                onClick={() => courseId !== null && void load(courseId, page + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
