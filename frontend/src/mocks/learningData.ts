export type Enrollment = {
  id: number;
  title: string;
  category: string;
  trainer: string;
  progress: number;
  nextLesson: string;
  completedLessons: number;
  totalLessons: number;
};

export type AssignmentStatus = 'To do' | 'Submitted' | 'Graded';

export type Assignment = {
  id: number;
  title: string;
  course: string;
  dueLabel: string;
  dueDate: string;
  status: AssignmentStatus;
  points: string;
  description: string;
};

export const enrollments: Enrollment[] = [
  {
    id: 1,
    title: 'Foundations of User Experience',
    category: 'Design',
    trainer: 'Maya Chen',
    progress: 72,
    nextLesson: 'Prototyping and usability testing',
    completedLessons: 18,
    totalLessons: 25,
  },
  {
    id: 2,
    title: 'Data Analysis with Python',
    category: 'Technology',
    trainer: 'Jordan Lee',
    progress: 48,
    nextLesson: 'Working with data frames',
    completedLessons: 12,
    totalLessons: 25,
  },
  {
    id: 3,
    title: 'Project Management Essentials',
    category: 'Business',
    trainer: 'Avery Patel',
    progress: 25,
    nextLesson: 'Building a project timeline',
    completedLessons: 5,
    totalLessons: 20,
  },
];

export const assignments: Assignment[] = [
  {
    id: 1,
    title: 'Usability test plan',
    course: 'Foundations of User Experience',
    dueLabel: 'Due tomorrow',
    dueDate: 'Dec 3, 2026',
    status: 'To do',
    points: '20 points',
    description:
      'Create a short usability test plan for the product concept from your course project.',
  },
  {
    id: 2,
    title: 'Explore a dataset',
    course: 'Data Analysis with Python',
    dueLabel: 'Due in 4 days',
    dueDate: 'Dec 6, 2026',
    status: 'To do',
    points: '30 points',
    description:
      'Use the techniques from this module to inspect, clean, and summarize a sample dataset.',
  },
  {
    id: 3,
    title: 'Project scope statement',
    course: 'Project Management Essentials',
    dueLabel: 'Submitted',
    dueDate: 'Submitted Nov 29, 2026',
    status: 'Submitted',
    points: '15 points',
    description:
      'Your scope statement has been submitted and is waiting for trainer feedback.',
  },
  {
    id: 4,
    title: 'Learning reflection',
    course: 'Foundations of User Experience',
    dueLabel: 'Graded',
    dueDate: 'Graded Nov 26, 2026',
    status: 'Graded',
    points: '10 / 10 points',
    description:
      'You received full marks for this reflection. Review the trainer feedback in the course.',
  },
];
