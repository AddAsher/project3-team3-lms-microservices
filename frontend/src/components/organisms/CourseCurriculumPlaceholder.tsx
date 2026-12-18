export type CurriculumLessonSummary = {
  id: number | string;
  title: string;
  order: number;
};

export type CurriculumModuleSummary = {
  id: number | string;
  title: string;
  order: number;
  lessons: readonly CurriculumLessonSummary[];
};

/** M3 response shape at the M2 boundary; M2 does not fetch or own this data. */
export type CourseCurriculumData = {
  courseId: number;
  modules: readonly CurriculumModuleSummary[];
};

export type CourseCurriculumPlaceholderProps = {
  /** Stable M2-to-M3 identifier. M3 can use it to load modules and lessons later. */
  courseId: number;
  courseTitle: string;
  curriculum?: CourseCurriculumData;
};

/** M2 owns the course shell; M3 can replace this placeholder with curriculum content. */
export default function CourseCurriculumPlaceholder({
  courseId,
  courseTitle,
  curriculum,
}: CourseCurriculumPlaceholderProps) {
  if (curriculum) {
    return (
      <div className="curriculum-placeholder" data-course-id={courseId}>
        <span>Course Modules</span>
        <ul>
          {[...curriculum.modules]
            .sort((a, b) => a.order - b.order)
            .map((module) => (
              <li key={module.id}>
                {module.title} ({module.lessons.length} lessons)
              </li>
            ))}
        </ul>
      </div>
    );
  }

  return (
    <div
      className="curriculum-placeholder"
      data-course-id={courseId}
      data-testid="curriculum-placeholder"
    >
      <span>Course Modules</span>
      <span>Curriculum for {courseTitle} will come from Module 3.</span>
    </div>
  );
}
