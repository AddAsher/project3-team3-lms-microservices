import type { CourseModule } from '../../../types/content';
import { LessonItem } from '../../molecules/LessonItem/LessonItem';

type CourseOutlineProps = {
  modules: CourseModule[];
  onSelectLesson: (lessonId: number) => void;
  completedLessonIds?: number[];
};

// Smallest position first. Copies the list so the original isn't changed.
const byPosition = <T extends { position: number }>(items: T[]) =>
  [...items].sort((a, b) => a.position - b.position);

// Every module title, with a LessonItem for each of its lessons.
export const CourseOutline = ({
  modules,
  onSelectLesson,
  completedLessonIds = [],
}: CourseOutlineProps) => {
  if (modules.length === 0) {
    return <p className="text-gray-600">No content yet</p>;
  }

  return (
    <div className="space-y-4">
      {byPosition(modules).map((module) => (
        <section key={module.id}>
          <h3 className="mb-1 font-semibold text-gray-900">{module.title}</h3>
          {byPosition(module.lessons).map((lesson) => (
            <LessonItem
              key={lesson.id}
              lesson={lesson}
              onSelect={onSelectLesson}
              completed={completedLessonIds.includes(lesson.id)}
            />
          ))}
        </section>
      ))}
    </div>
  );
};
