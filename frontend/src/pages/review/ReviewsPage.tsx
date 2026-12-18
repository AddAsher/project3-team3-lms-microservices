import { useEffect, useState } from 'react';
import { isApiError } from '../../services/apiError';
import { reviewService } from '../../services/reviewService';
import type { FormEvent } from 'react';
import { Alert, Badge, Button, Label } from '../../components/atoms';
import type { ReviewEnrolment, ReviewItem, ReviewSummary } from '../../services/reviewService';

export default function ReviewsPage() {
  const [course, setCourse] = useState('');
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [improvement, setImprovement] = useState('');
  const [message, setMessage] = useState('');
  const [hasError, setHasError] = useState(false);
  const [enrolments, setEnrolments] = useState<ReviewEnrolment[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [recentReviews, setRecentReviews] = useState<ReviewItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState('');
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [refreshCount, setRefreshCount] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);

  const selectedEnrollment = enrolments.find((item) => String(item.id) === course);
  const selectedCourseId = selectedEnrollment?.courseId;
  const selectedCourseTitle = selectedEnrollment?.courseTitle || `Course ${selectedCourseId}`;

  useEffect(() => {
    let cancelled = false;

    reviewService
      .getCompletedEnrolments()
      .then((items) => {
        if (!cancelled) setEnrolments(items);
      })
      .catch(() => {
        if (!cancelled) {
          setHasError(true);
          setMessage('Could not load completed courses. Please sign in and refresh.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (selectedCourseId === undefined) return;

    let cancelled = false;

    Promise.all([
      reviewService.listForCourse(selectedCourseId, page),
      reviewService.getSummary(selectedCourseId),
    ])
      .then(([result, ratingSummary]) => {
        if (!cancelled) {
          setRecentReviews(result.content);
          setTotalPages(result.totalPages);
          setSummary(ratingSummary);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setReviewsError(
            isApiError(error) ? error.message : 'Could not load reviews. Please try again.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setReviewsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCourseId, page, refreshCount]);

  function prepareReviewsLoad() {
    setReviewsLoading(true);
    setReviewsError('');
    setRecentReviews([]);
    setTotalPages(0);
    setSummary(null);
  }

  function clearMessage() {
    setMessage('');
    setHasError(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) return;

    if (!course || !rating || !review.trim() || !improvement.trim()) {
      setHasError(true);
      setMessage('Please select a course, choose a rating, and write a review.');
      return;
    }

    setSubmitting(true);
    setHasError(false);
    setMessage('');

    try {
      await reviewService.create(Number(course), {
        rating,
        reviewText: review.trim(),
        whatHelpedMost: review.trim(),
        whatCouldImprove: improvement.trim(),
      });

      setMessage('Your review was saved successfully.');
      setReview('');
      setImprovement('');
      setHoverRating(0);
      setRating(0);
      prepareReviewsLoad();
      setPage(0);
      setRefreshCount((count) => count + 1);
    } catch (error: unknown) {
      setHasError(true);
      setMessage(
        isApiError(error) ? error.message : 'Could not save your review. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 text-gray-900">
      <header>
        <h1 className="text-2xl font-semibold">Reviews</h1>
        <p className="mt-2 text-sm text-gray-600">Share feedback about your learning experience.</p>
      </header>

      <section
        aria-labelledby="review-form-heading"
        className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6"
      >
        <h2 id="review-form-heading" className="mb-6 text-lg font-semibold">
          Leave a Course Review
        </h2>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <Label htmlFor="course" required>
              Select Course
            </Label>
            <select
              disabled={loading || submitting}
              id="course"
              value={course}
              onChange={(event) => {
                const nextCourse = event.target.value;

                if (nextCourse !== course && nextCourse !== '') {
                  prepareReviewsLoad();
                }

                setCourse(nextCourse);
                setPage(0);
                clearMessage();
              }}
              required
              className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <option value="">Choose a course</option>
              {enrolments.map((enrolment) => (
                <option key={enrolment.id} value={enrolment.id}>
                  {enrolment.courseTitle || `Course ${enrolment.courseId}`}
                </option>
              ))}
            </select>
            {loading && <p className="mt-2 text-sm text-gray-600">Loading completed courses…</p>}

            {!loading && enrolments.length === 0 && (
              <p className="mt-2 text-sm text-gray-600">
                No completed courses are available to review.
              </p>
            )}
          </div>

          <fieldset className="min-w-0 rounded-md border border-gray-300 p-4">
            <legend className="px-1 text-sm font-medium text-gray-700">
              Course Rating
              <span className="ml-0.5 text-red-600" aria-hidden="true">
                *
              </span>
            </legend>

            <div className="inline-flex flex-col items-center gap-2">
              <div className="flex items-center gap-2" onMouseLeave={() => setHoverRating(0)}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <label
                    key={star}
                    className="cursor-pointer rounded-md"
                    onMouseEnter={() => setHoverRating(star)}
                  >
                    <input
                      type="radio"
                      name="rating"
                      value={star}
                      aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
                      checked={rating === star}
                      onChange={() => {
                        setRating(star);
                        clearMessage();
                      }}
                      required
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="inline-flex h-11 w-11 -translate-y-0.5 items-center justify-center rounded-md text-4xl leading-none text-yellow-600 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600"
                    >
                      {star <= (hoverRating || rating) ? '★' : '☆'}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </fieldset>

          <div>
            <Label htmlFor="review" required>
              What helped you most?
            </Label>
            <textarea
              id="review"
              rows={4}
              maxLength={2000}
              disabled={submitting}
              value={review}
              onChange={(event) => {
                setReview(event.target.value);
                clearMessage();
              }}
              placeholder="Which lessons, activities, or explanations helped you learn?"
              required
              className="mt-2 w-full resize-y rounded-md border border-gray-300 bg-white p-3 text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            />
          </div>

          <div>
            <Label htmlFor="improvement" required>
              What could be improved?
            </Label>
            <textarea
              id="improvement"
              rows={4}
              maxLength={2000}
              required
              disabled={submitting}
              value={improvement}
              onChange={(event) => {
                setImprovement(event.target.value);
                clearMessage();
              }}
              placeholder="Share a specific suggestion, or say what worked well as it is."
              className="mt-2 w-full resize-y rounded-md border border-gray-300 bg-white p-3 text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={loading || submitting || enrolments.length === 0}>
              {submitting ? 'Saving…' : 'Submit Review'}
            </Button>
          </div>

          {message && (
            <Alert variant={hasError ? 'error' : 'info'} role={hasError ? 'alert' : 'status'}>
              {message}
            </Alert>
          )}
        </form>
      </section>

      <section
        aria-labelledby="recent-reviews-heading"
        className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6"
      >
        <h2 id="recent-reviews-heading" className="text-lg font-semibold">
          Recent Reviews
        </h2>
        {selectedCourseId !== undefined && !reviewsLoading && !reviewsError && summary && (
          <div className="mt-3 mb-4">
            {summary.reviewCount === 0 || summary.averageRating === null ? (
              <p className="text-sm text-gray-600">No ratings yet</p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span aria-hidden="true" className="text-xl text-yellow-600">
                  {'★'.repeat(Math.round(summary.averageRating))}
                  {'☆'.repeat(5 - Math.round(summary.averageRating))}
                </span>
                <span className="font-semibold text-gray-900">
                  {summary.averageRating.toFixed(1)}/5 Stars
                </span>
                <span className="text-sm text-gray-600">
                  {summary.reviewCount} {summary.reviewCount === 1 ? 'review' : 'reviews'}
                </span>
              </div>
            )}
          </div>
        )}
        <div className="mt-2 text-sm text-gray-600">
          {selectedCourseId === undefined ? (
            <p className="mt-2 text-sm text-gray-600">Select a course to see its reviews.</p>
          ) : reviewsLoading ? (
            <p role="status" className="mt-2 text-sm text-gray-600">
              Loading reviews…
            </p>
          ) : reviewsError ? (
            <div className="mt-4 space-y-3">
              <Alert variant="error">{reviewsError}</Alert>
              <Button
                variant="secondary"
                onClick={() => {
                  prepareReviewsLoad();
                  setRefreshCount((count) => count + 1);
                }}
              >
                Retry loading reviews
              </Button>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {recentReviews.length === 0 ? (
                <p className="text-sm text-gray-600">No reviews for this course yet.</p>
              ) : (
                recentReviews.map((item) => (
                  <article key={item.id} className="rounded-md border border-gray-200 p-4">
                    <h3 className="mb-2 text-base font-semibold text-gray-900">
                      {selectedCourseTitle}
                    </h3>

                    {item.completionVerified === true && (
                      <Badge
                        variant="green"
                        title="Course completion was verified when this review was submitted."
                      >
                        Verified Completion
                      </Badge>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <span aria-hidden="true" className="text-xl text-yellow-600">
                        {'★'.repeat(item.rating)}
                        {'☆'.repeat(5 - item.rating)}
                      </span>
                      <span className="text-sm font-medium text-gray-900">
                        {item.rating}/5 Stars
                      </span>
                    </div>
                    {item.whatHelpedMost && item.whatCouldImprove ? (
                      <dl className="mt-3 space-y-3 text-sm text-gray-700">
                        <div>
                          <dt className="font-semibold">What helped you most?</dt>
                          <dd className="mt-1 whitespace-pre-wrap break-words">
                            {item.whatHelpedMost}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold">What could be improved?</dt>
                          <dd className="mt-1 whitespace-pre-wrap break-words">
                            {item.whatCouldImprove}
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-700">
                        {item.reviewText}
                      </p>
                    )}
                  </article>
                ))
              )}

              {totalPages > 1 && (
                <nav
                  aria-label="Reviews pagination"
                  className="flex items-center justify-between gap-3"
                >
                  <Button
                    variant="secondary"
                    disabled={page === 0}
                    onClick={() => {
                      prepareReviewsLoad();
                      setPage((current) => current - 1);
                    }}
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-gray-600">
                    Page {page + 1} of {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={page >= totalPages - 1}
                    onClick={() => {
                      prepareReviewsLoad();
                      setPage((current) => current + 1);
                    }}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
