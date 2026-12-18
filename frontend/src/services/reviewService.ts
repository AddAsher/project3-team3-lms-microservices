import { apiClient } from './apiClient';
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

export const reviewService = {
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
