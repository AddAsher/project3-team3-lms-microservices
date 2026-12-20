import type { CourseModule, LessonProgress } from '../types/content';

export const mockModules: CourseModule[] = [
  {
    id: '1',
    courseId: '1',
    title: 'Java Basics',
    description: 'Start here',
    position: 1,
    lessons: [
      {
        id: '101',
        moduleId: '1',
        title: 'Variables',
        lessonType: 'VIDEO',
        description: 'Declaring and using variables',
        resourceUrl: 'https://example.com/variables',
        durationMinutes: 10,
        position: 1,
        required: true,
      },
      {
        id: '102',
        moduleId: '1',
        title: 'Loops',
        lessonType: 'ARTICLE',
        description: 'Repeating work with for and while',
        resourceUrl: 'https://example.com/loops',
        durationMinutes: 15,
        position: 2,
        required: true,
      },
      {
        id: '103',
        moduleId: '1',
        title: 'Extra practice',
        lessonType: 'LINK',
        resourceUrl: 'https://example.com/extra-practice',
        position: 3,
        required: false,
      },
    ],
  },
  {
    id: '2',
    courseId: '1',
    title: 'OOP',
    description: 'Object-oriented programming in Java',
    position: 2,
    lessons: [
      {
        id: '201',
        moduleId: '2',
        title: 'Classes',
        lessonType: 'VIDEO',
        description: 'Creating classes and objects',
        resourceUrl: 'https://example.com/classes',
        durationMinutes: 20,
        position: 1,
        required: true,
      },
      {
        id: '202',
        moduleId: '2',
        title: 'Inheritance',
        lessonType: 'PDF',
        description: 'Extending classes and overriding methods',
        resourceUrl: 'https://example.com/inheritance.pdf',
        durationMinutes: 25,
        position: 2,
        required: true,
      },
    ],
  },
];

// A lesson with no row here has not been started.
export const mockProgress: LessonProgress[] = [
  {
    lessonId: '101',
    learnerId: '00000000-0000-4000-8000-000000000008',
    status: 'COMPLETED',
    completedAt: '2026-11-24T10:00:00Z',
  },
  {
    lessonId: '102',
    learnerId: '00000000-0000-4000-8000-000000000008',
    status: 'IN_PROGRESS',
    completedAt: null,
  },
];

// Who is enrolled in which course. A stand-in until M4 (Enrolment) provides the real check.
// Learner 8 is learner1@lms.test, the demo LEARNER account (src/mocks/identity.ts).
export const mockEnrolments = [{ learnerId: '00000000-0000-4000-8000-000000000008', courseId: '1' }];
