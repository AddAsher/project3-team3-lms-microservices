import type { CourseModule, LessonDraft } from '../../../types/content';
import { moveItem } from '../../../utils/moveItem';
import { temporaryId } from '../../../utils/temporaryId';
import { ReorderControls } from '../../molecules/ReorderControls/ReorderControls';
import { LessonForm } from '../LessonForm/LessonForm';

type ModuleEditorProps = {
  module: CourseModule;
  onChange: (updatedModule: CourseModule) => void;
};

// Edits one module: reorder its lessons and add new ones.
// It doesn't keep the module itself. It hands the updated module up with onChange.
export const ModuleEditor = ({ module, onChange }: ModuleEditorProps) => {
  const lessons = [...module.lessons].sort((a, b) => a.position - b.position);

  const moveLesson = (index: number, direction: 'up' | 'down') => {
    onChange({ ...module, lessons: moveItem(lessons, index, direction) });
  };

  const addLesson = (draft: LessonDraft) => {
    const newLesson = {
      ...draft,
      id: temporaryId(), // until the backend gives a real one
      moduleId: module.id,
      position: lessons.length + 1, // goes at the end
    };
    onChange({ ...module, lessons: [...lessons, newLesson] });
  };

  return (
    <section className="flex-1 space-y-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h3 className="text-lg font-semibold text-gray-900">{module.title}</h3>

      {lessons.length === 0 ? <p className="text-gray-600">No lessons yet</p> : null}
      <ul className="space-y-2">
        {lessons.map((lesson, index) => (
          <li key={lesson.id} className="flex items-center gap-2">
            <ReorderControls
              itemName={lesson.title}
              onMoveUp={() => moveLesson(index, 'up')}
              onMoveDown={() => moveLesson(index, 'down')}
              isFirst={index === 0}
              isLast={index === lessons.length - 1}
            />
            <span className="text-xs text-gray-500">{lesson.lessonType}</span>
            <span>{lesson.title}</span>
          </li>
        ))}
      </ul>

      <div className="border-t border-gray-200 pt-4">
        <LessonForm onSubmit={addLesson} />
      </div>
    </section>
  );
};
