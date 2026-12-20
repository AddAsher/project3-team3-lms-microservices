import { apiClient } from '../api/client';
import { MOCK_REVIEW } from './env';
import { reviewMock } from './review/reviewMock';
import type { PageResponse } from '../types/api';
import type { components } from '../api/types/review-service';

export interface ReviewEnrolment {
  id: string;
  courseId: string;
  courseTitle?: string;
  status: string;
}

export interface CreateReviewRequest {
  rating: number;
  reviewText: string;
  whatHelpedMost?: string;
  whatCouldImprove?: string;
}

export type ModerationStatus = 'VISIBLE' | 'HIDDEN';

export interface ReviewItem {
  id: string;
  rating: number;
  reviewText: string;
  createdAt: string;
  whatHelpedMost?: string | null;
  whatCouldImprove?: string | null;
  completionVerified?: boolean;
  moderationStatus?: ModerationStatus;
}

export interface ModerationCourse {
  courseId: string;
  courseTitle: string;
  reviewCount: number;
}

export interface ReviewSummary {
  courseId: string;
  reviewCount: number;
  averageRating: number | null;
}

type ReviewView = Required<components['schemas']['ReviewView']>;
type CompletedEnrolment = Required<components['schemas']['CompletedEnrolment']>;

const PAGE_SIZE = 5;

function pageOf(reviews: ReviewView[], page: number): PageResponse<ReviewItem> {
  return {
    content: reviews.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((review) => ({
      id: review.id,
      rating: review.rating,
      reviewText: review.comment,
      createdAt: review.createdAt,
      moderationStatus: review.moderationStatus,
      completionVerified: true,
    })),
    page,
    size: PAGE_SIZE,
    totalElements: reviews.length,
    totalPages: Math.ceil(reviews.length / PAGE_SIZE),
  };
}

/** Review Service through the gateway (VITE_MOCK_REVIEW=false). */
export const reviewApi = {
  async getCompletedEnrolments(): Promise<ReviewEnrolment[]> {
    const { data } = await apiClient.get<CompletedEnrolment[]>(
      '/review/eligible-enrolments',
    );
    return Promise.all(
      data.map(async (item) => {
        const enrolment = { ...item, status: 'COMPLETED' };
        try {
          const { data } = await apiClient.get<{ title: string }>(`/courses/${item.courseId}`);
          return data.title ? { ...enrolment, courseTitle: data.title } : enrolment;
        } catch {
          return enrolment;
        }
      }),
    );
  },

  async create(enrolmentId: string, request: CreateReviewRequest): Promise<void> {
    const comment = request.whatHelpedMost && request.whatCouldImprove
      ? `What helped most: ${request.whatHelpedMost}\n\nWhat could improve: ${request.whatCouldImprove}`
      : request.reviewText;
    await apiClient.post(`/enrolments/${enrolmentId}/reviews`, { rating: request.rating, comment });
  },

  async listForCourse(courseId: string, page = 0): Promise<PageResponse<ReviewItem>> {
    const { data } = await apiClient.get<ReviewView[]>(`/review/courses/${courseId}/reviews`);
    return pageOf(data, page);
  },

  async listReviewedCourses(): Promise<ModerationCourse[]> {
    const { data } = await apiClient.get<Required<components['schemas']['ReviewedCourse']>[]>('/admin/reviews/courses');
    const courses = await Promise.all(data.map(async (course) => {
      const fallback = 'Course ' + course.courseId;
      try {
        const { data } = await apiClient.get<{ title: string }>(`/courses/${course.courseId}`);
        return { ...course, courseTitle: data.title || fallback };
      } catch {
        // A deleted or temporarily unavailable course must remain moderatable.
        return { ...course, courseTitle: fallback };
      }
    }));
    return courses.sort((a, b) => a.courseTitle.localeCompare(b.courseTitle));
  },

  async listForModeration(courseId: string, page = 0): Promise<PageResponse<ReviewItem>> {
    const { data } = await apiClient.get<ReviewView[]>('/admin/reviews', { params: { courseId } });
    return pageOf(data, page);
  },

  async getSummary(courseId: string): Promise<ReviewSummary> {
    const { data } = await apiClient.get<ReviewSummary>(`/courses/${courseId}/rating`);
    return data;
  },

  async hide(reviewId: string): Promise<void> {
    await apiClient.patch(`/admin/reviews/${reviewId}/moderation`, { status: 'HIDDEN' });
  },

  async restore(reviewId: string): Promise<void> {
    await apiClient.patch(`/admin/reviews/${reviewId}/moderation`, { status: 'VISIBLE' });
  },
};

export type ReviewImplementation = typeof reviewApi;

function implementation(): ReviewImplementation {
  return MOCK_REVIEW ? reviewMock : reviewApi;
}

export const reviewService: ReviewImplementation = {
  getCompletedEnrolments: () => implementation().getCompletedEnrolments(),
  create: (enrolmentId, request) => implementation().create(enrolmentId, request),
  listForCourse: (courseId, page) => implementation().listForCourse(courseId, page),
  listReviewedCourses: () => implementation().listReviewedCourses(),
  listForModeration: (courseId, page) => implementation().listForModeration(courseId, page),
  getSummary: (courseId) => implementation().getSummary(courseId),
  hide: (reviewId) => implementation().hide(reviewId),
  restore: (reviewId) => implementation().restore(reviewId),
};
