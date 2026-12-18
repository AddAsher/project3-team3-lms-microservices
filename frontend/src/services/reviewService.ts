import { apiClient } from '../api/client';
import { MOCK_REVIEW } from './env';
import { reviewMock } from './review/reviewMock';
import type { PageResponse } from '../types/api';

export interface ReviewEnrolment {
  id: number;
  courseId: number;
  courseTitle?: string;
  status: string;
}

export interface CreateReviewRequest {
  rating: number;
  reviewText: string;
  whatHelpedMost?: string;
  whatCouldImprove?: string;
}

export interface ReviewItem {
  id: number;
  rating: number;
  reviewText: string;
  createdAt: string;
  whatHelpedMost?: string | null;
  whatCouldImprove?: string | null;
  completionVerified?: boolean;
}

export interface ReviewSummary {
  courseId: number;
  reviewCount: number;
  averageRating: number | null;
}

/** review-service through the gateway (VITE_MOCK_REVIEW=false). */
export const reviewApi = {
  async getCompletedEnrolments(): Promise<ReviewEnrolment[]> {
    const response = await apiClient.get<ReviewEnrolment[]>('/enrolments');

    const completed = response.data.filter((enrolment) => enrolment.status === 'COMPLETED');
    return Promise.all(
      completed.map(async (enrolment) => {
        try {
          const { data } = await apiClient.get<{ title: string }>(`/courses/${enrolment.courseId}`);
          return data.title ? { ...enrolment, courseTitle: data.title } : enrolment;
        } catch {
          return enrolment;
        }
      }),
    );
  },

  async create(enrolmentId: number, request: CreateReviewRequest) {
    await apiClient.post(`/enrolments/${enrolmentId}/reviews`, request);
  },

  async listForCourse(courseId: number, page = 0): Promise<PageResponse<ReviewItem>> {
    const response = await apiClient.get<PageResponse<ReviewItem>>(`/courses/${courseId}/reviews`, {
      params: { page, size: 5 },
    });

    return response.data;
  },

  async getSummary(courseId: number): Promise<ReviewSummary> {
    const response = await apiClient.get<ReviewSummary>(`/courses/${courseId}/reviews/summary`);

    return response.data;
  },

  async hide(reviewId: number): Promise<void> {
    await apiClient.delete(`/reviews/${reviewId}`);
  },
};

export type ReviewImplementation = typeof reviewApi;

/** VITE_MOCK_REVIEW (default on) picks the in-memory mock; read on every call so tests can flip it. */
function implementation(): ReviewImplementation {
  return MOCK_REVIEW ? reviewMock : reviewApi;
}

/** What the review pages call. */
export const reviewService: ReviewImplementation = {
  getCompletedEnrolments: () => implementation().getCompletedEnrolments(),
  create: (enrolmentId, request) => implementation().create(enrolmentId, request),
  listForCourse: (courseId, page) => implementation().listForCourse(courseId, page),
  getSummary: (courseId) => implementation().getSummary(courseId),
  hide: (reviewId) => implementation().hide(reviewId),
};
