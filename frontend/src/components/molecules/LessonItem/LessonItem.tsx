import type { Lesson } from '../../../types/content';
import { Button } from '../../atoms/Button/Button';

type LessonItemProps = {
  lesson: Lesson;
  onSelect: (lessonId: string) => void;
  completed?: boolean;
};

// One clickable row in the course outline.
export const LessonItem = ({ lesson, onSelect, completed = false }: LessonItemProps) => (
  <Button variant="ghost" className="w-full justify-start" onClick={() => onSelect(lesson.id)}>
    <span className="text-xs text-gray-500">{lesson.lessonType}</span> <span>{lesson.title}</span>
    {lesson.durationMinutes ? (
      <span className="text-xs text-gray-500"> {lesson.durationMinutes} min</span>
    ) : null}
    {completed && <span className="text-green-600"> ✓</span>}
  </Button>
);
