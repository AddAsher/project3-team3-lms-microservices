import {
  changeCourseStatus,
  getDraftCourses,
  saveDraftCourse,
  updateDraftCourse,
} from './courseStorage';
import type { CourseDraft } from './courseStorage';

const draft: CourseDraft = {
  id: 1,
  title: 'Java Fundamentals',
  category: 'Programming',
  summary: 'Learn Java basics.',
  description: 'A beginner-friendly course.',
  objectives: 'Understand Java syntax.',
  prerequisites: 'None',
  status: 'DRAFT',
  trainerId: '00000000-0000-4000-8000-000000000001',
  trainerName: 'Alex Johnson',
};

describe('courseStorage', () => {
  beforeEach(() => localStorage.clear());

  test.each(['not valid JSON', '{}'])('treats invalid stored drafts (%s) as empty', (stored) => {
    localStorage.setItem('lms-m2-demo-drafts', stored);
    expect(getDraftCourses()).toEqual([]);
  });

  test('rejects updates to missing or published courses', () => {
    expect(updateDraftCourse(draft)).toBe(false);
    expect(changeCourseStatus(draft.id, 'PUBLISHED')).toBe(false);
    saveDraftCourse({ ...draft, status: 'PUBLISHED' });
    expect(updateDraftCourse({ ...draft, title: 'Changed' })).toBe(false);
    expect(getDraftCourses()[0].title).toBe(draft.title);
  });

  test('saves and reads a draft course', () => {
    saveDraftCourse(draft);
    expect(getDraftCourses()).toEqual([draft]);
  });

  test('updates an existing draft without creating a duplicate', () => {
    saveDraftCourse(draft);

    expect(updateDraftCourse({ ...draft, title: 'Updated Java' })).toBe(true);
    expect(getDraftCourses()).toHaveLength(1);
    expect(getDraftCourses()[0].title).toBe('Updated Java');
  });

  test('publishes and archives courses through the lifecycle rules', () => {
    saveDraftCourse(draft);

    expect(changeCourseStatus(draft.id, 'PUBLISHED')).toBe(true);
    expect(getDraftCourses()[0].status).toBe('PUBLISHED');
    expect(changeCourseStatus(draft.id, 'ARCHIVED')).toBe(true);
    expect(getDraftCourses()[0].status).toBe('ARCHIVED');
    expect(changeCourseStatus(draft.id, 'PUBLISHED')).toBe(false);
  });

  test('does not publish a draft with missing required fields', () => {
    saveDraftCourse({ ...draft, title: '' });

    expect(changeCourseStatus(draft.id, 'PUBLISHED')).toBe(false);
    expect(getDraftCourses()[0].status).toBe('DRAFT');
  });
});
