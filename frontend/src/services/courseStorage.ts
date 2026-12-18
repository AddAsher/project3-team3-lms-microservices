export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export type CourseDraft = {
  id: number;
  title: string;
  category: string;
  summary: string;
  description: string;
  objectives: string;
  prerequisites: string;
  status: CourseStatus;
  trainerId: number;
  trainerName: string;
};

const STORAGE_KEY = 'lms-m2-demo-drafts';

// Read saved courses
export function getDraftCourses(): CourseDraft[] {
  const saved = localStorage.getItem(STORAGE_KEY);

  if (!saved) return [];

  try {
    const courses: unknown = JSON.parse(saved);

    return Array.isArray(courses) ? (courses as CourseDraft[]) : [];
  } catch {
    return [];
  }
}

// Save a newly created course
export function saveDraftCourse(course: CourseDraft): void {
  const courses = getDraftCourses();

  courses.push(course);

  localStorage.setItem(STORAGE_KEY, JSON.stringify(courses));
}

// Update course information
export function updateDraftCourse(updatedCourse: CourseDraft): boolean {
  const courses = getDraftCourses();

  const index = courses.findIndex((course) => course.id === updatedCourse.id);

  if (index === -1 || courses[index].status !== 'DRAFT') {
    return false;
  }

  courses[index] = updatedCourse;

  localStorage.setItem(STORAGE_KEY, JSON.stringify(courses));

  return true;
}

// Change course status
export function changeCourseStatus(courseId: number, newStatus: CourseStatus): boolean {
  const courses = getDraftCourses();

  const course = courses.find((item) => item.id === courseId);

  if (!course) return false;

  // Allowed demo status changes
  const hasRequiredPublishFields = Boolean(
    course.title.trim() && course.category.trim() && course.summary.trim() && course.trainerId,
  );
  const canPublish =
    course.status === 'DRAFT' && newStatus === 'PUBLISHED' && hasRequiredPublishFields;

  const canArchive =
    (course.status === 'DRAFT' || course.status === 'PUBLISHED') && newStatus === 'ARCHIVED';

  if (!canPublish && !canArchive) {
    return false;
  }

  course.status = newStatus;

  localStorage.setItem(STORAGE_KEY, JSON.stringify(courses));

  return true;
}
