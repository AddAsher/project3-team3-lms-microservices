import { Button } from '../../atoms';
import type { Lesson, LessonType } from '../../../types/content';

type LessonViewerProps = {
  lesson?: Lesson;
  completed?: boolean; // has this learner already finished the lesson?
  completionPending?: boolean;
  onComplete?: (lesson: Lesson) => void; // runs with the shown lesson when "Mark as complete" is clicked
};

// The link text for each kind of lesson.
const linkLabels: Record<LessonType, string> = {
  VIDEO: 'Watch video',
  ARTICLE: 'Read article',
  PDF: 'Open PDF',
  LINK: 'Open link',
};

// Shows one lesson in detail, or a hint when no lesson is selected.
export const LessonViewer = ({
  lesson,
  completed = false,
  completionPending = false,
  onComplete,
}: LessonViewerProps) => {
  if (!lesson) {
    return <p className="text-gray-600">Select a lesson to start</p>;
  }

  const details = [
    lesson.lessonType,
    lesson.durationMinutes ? `${lesson.durationMinutes} min` : null,
    lesson.required ? 'Required' : 'Optional',
  ];

  return (
    <article className="space-y-3">
      <h2 className="text-xl font-semibold text-gray-900">{lesson.title}</h2>
      <p className="text-sm text-gray-500">{details.filter(Boolean).join(' · ')}</p>
      {lesson.description ? <p className="text-gray-700">{lesson.description}</p> : null}
      <a
        className="inline-block font-medium text-blue-600 hover:underline"
        href={lesson.resourceUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        {linkLabels[lesson.lessonType]} ↗
      </a>
      {completed ? (
        <p className="font-medium text-green-700">✓ Completed</p>
      ) : (
        <div>
          <Button disabled={completionPending} onClick={() => onComplete?.(lesson)}>
            Mark as complete
          </Button>
        </div>
      )}
    </article>
  );
};
