/*
 * In-memory review-service (VITE_MOCK_REVIEW=true, the default until M5 wires the review pages).
 * Same shapes and rules as services/reviewService.ts's reviewApi: one review per enrolment
 * (409 REVIEW_EXISTS), rating 1–5, five reviews per page, hidden reviews leave the list.
 */
import { createApiError } from '../../api/errors';
import type { PageResponse } from '../../types/api';
import type {
  CreateReviewRequest,
  ReviewEnrolment,
  ReviewItem,
  ReviewSummary,
} from '../reviewService';

const PAGE_SIZE = 5;

/** Completed enrolments of the signed-in learner (course ids match src/mocks/mockCourses.ts). */
const completedEnrolments: ReviewEnrolment[] = [
  { id: 101, courseId: 1, courseTitle: 'Java Fundamentals', status: 'COMPLETED' },
  { id: 102, courseId: 2, courseTitle: 'React Development', status: 'COMPLETED' },
];

interface StoredReview extends ReviewItem {
  courseId: number;
  enrolmentId: number | null;
  hidden: boolean;
}

function seedReviews(): StoredReview[] {
  return [
    {
      id: 1,
      courseId: 1,
      enrolmentId: null,
      rating: 5,
      reviewText: 'Clear explanations and good exercises.',
      createdAt: '2026-11-02T10:00:00Z',
      completionVerified: true,
      hidden: false,
    },
    {
      id: 2,
      courseId: 1,
      enrolmentId: null,
      rating: 4,
      reviewText: 'Solid introduction, a bit fast at the end.',
      createdAt: '2026-11-05T14:30:00Z',
      completionVerified: true,
      hidden: false,
    },
    {
      id: 3,
      courseId: 2,
      enrolmentId: null,
      rating: 3,
      reviewText: 'Useful, but I wanted more on hooks.',
      createdAt: '2026-11-09T09:15:00Z',
      completionVerified: true,
      hidden: false,
    },
  ];
}

let reviews: StoredReview[] | null = null;
const store = () => (reviews ??= seedReviews());

/** Restores the seeded reviews (tests). */
export function resetReviewMock(): void {
  reviews = null;
}

/** The public part of a stored review (what review-service returns). */
const toItem = (review: StoredReview): ReviewItem => ({
  id: review.id,
  rating: review.rating,
  reviewText: review.reviewText,
  createdAt: review.createdAt,
  whatHelpedMost: review.whatHelpedMost,
  whatCouldImprove: review.whatCouldImprove,
  completionVerified: review.completionVerified,
});

export const reviewMock = {
  async getCompletedEnrolments(): Promise<ReviewEnrolment[]> {
    return completedEnrolments.map((enrolment) => ({ ...enrolment }));
  },

  async create(enrolmentId: number, request: CreateReviewRequest): Promise<void> {
    const path = `/api/v1/enrolments/${enrolmentId}/reviews`;
    const enrolment = completedEnrolments.find((item) => item.id === enrolmentId);
    if (!enrolment) throw createApiError(404, 'NOT_FOUND', 'Enrolment not found', path);
    if (!Number.isInteger(request.rating) || request.rating < 1 || request.rating > 5) {
      throw createApiError(400, 'VALIDATION_FAILED', 'Validation failed', path, {
        rating: 'Rating must be between 1 and 5',
      });
    }
    if (store().some((review) => review.enrolmentId === enrolmentId)) {
      throw createApiError(409, 'REVIEW_EXISTS', 'You have already reviewed this course', path);
    }
    store().push({
      id: Math.max(0, ...store().map((review) => review.id)) + 1,
      courseId: enrolment.courseId,
      enrolmentId,
      rating: request.rating,
      reviewText: request.reviewText,
      whatHelpedMost: request.whatHelpedMost ?? null,
      whatCouldImprove: request.whatCouldImprove ?? null,
      createdAt: new Date().toISOString(),
      completionVerified: true,
      hidden: false,
    });
  },

  async listForCourse(courseId: number, page = 0): Promise<PageResponse<ReviewItem>> {
    const visible = store()
      .filter((review) => review.courseId === courseId && !review.hidden)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      content: visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(toItem),
      page,
      size: PAGE_SIZE,
      totalElements: visible.length,
      totalPages: Math.ceil(visible.length / PAGE_SIZE),
    };
  },

  async getSummary(courseId: number): Promise<ReviewSummary> {
    const visible = store().filter((review) => review.courseId === courseId && !review.hidden);
    const total = visible.reduce((sum, review) => sum + review.rating, 0);
    return {
      courseId,
      reviewCount: visible.length,
      averageRating: visible.length === 0 ? null : Math.round((total / visible.length) * 10) / 10,
    };
  },

  async hide(reviewId: number): Promise<void> {
    const review = store().find((item) => item.id === reviewId);
    if (!review)
      throw createApiError(404, 'NOT_FOUND', 'Review not found', `/api/v1/reviews/${reviewId}`);
    review.hidden = true;
  },
};
