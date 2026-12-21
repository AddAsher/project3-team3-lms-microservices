import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { CourseModule } from '../../types/content';
import { getCourseContent, saveCourseContent } from '../../services/contentService';
import { moveItem } from '../../utils/moveItem';
import { temporaryId } from '../../utils/temporaryId';
import { Alert, Button, Card } from '../../components/atoms';
import { FormField } from '../../components/molecules/FormField/FormField';
import { ReorderControls } from '../../components/molecules/ReorderControls/ReorderControls';
import { ModuleEditor } from '../../components/organisms/ModuleEditor/ModuleEditor';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

// The trainer's screen (/trainer/courses/:courseId/content): holds every module,
// lets the trainer edit, reorder and add, then save.
export const TrainerContentPage = () => {
  const courseId = useParams().courseId ?? ''; // the course id (UUID) from the URL
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [newModuleError, setNewModuleError] = useState<string>();
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');

  // Load the modules when the page opens.
  useEffect(() => {
    getCourseContent(courseId)
      .then(setModules)
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [courseId]);

  if (loading) {
    return <p className="text-gray-600">Loading…</p>;
  }

  if (loadError) {
    return <Alert variant="error">Could not load this course. Please try again.</Alert>;
  }

  const sortedModules = [...modules].sort((a, b) => a.position - b.position);

  // Every change goes through here, so the "Saved!" message disappears once something changes.
  const changeModules = (updated: CourseModule[]) => {
    setModules(updated);
    setSaveStatus('idle');
  };

  // A ModuleEditor reported an updated module: swap it into the list.
  const updateModule = (updated: CourseModule) => {
    changeModules(modules.map((module) => (module.id === updated.id ? updated : module)));
  };

  const moveModule = (index: number, direction: 'up' | 'down') => {
    changeModules(moveItem(sortedModules, index, direction));
  };

  const addModule = () => {
    if (newModuleTitle.trim() === '') {
      setNewModuleError('Module title is required');
      return;
    }
    const newModule: CourseModule = {
      id: temporaryId(), // until the backend gives a real one
      courseId,
      title: newModuleTitle.trim(),
      position: modules.length + 1, // goes at the end
      lessons: [],
    };
    changeModules([...modules, newModule]);
    setNewModuleTitle('');
    setNewModuleError(undefined);
  };

  const save = () => {
    setSaveStatus('saving');
    saveCourseContent(courseId, modules)
      .then((saved) => {
        setModules(saved); // the saved outline has the real ids from the backend
        setSaveStatus('saved');
      })
      .catch(() => setSaveStatus('error'));
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-gray-900">Edit course content</h1>

      {sortedModules.length === 0 ? <p className="text-gray-600">No modules yet</p> : null}
      {sortedModules.map((module, index) => (
        <div key={module.id} className="flex items-start gap-2">
          <ReorderControls
            itemName={module.title}
            onMoveUp={() => moveModule(index, 'up')}
            onMoveDown={() => moveModule(index, 'down')}
            isFirst={index === 0}
            isLast={index === sortedModules.length - 1}
          />
          <ModuleEditor module={module} onChange={updateModule} />
        </div>
      ))}

      <Card title="Add a module" className="space-y-3">
        <FormField
          label="Module title"
          value={newModuleTitle}
          onChange={(e) => setNewModuleTitle(e.target.value)}
          error={newModuleError}
        />
        <Button variant="secondary" onClick={addModule}>
          Add module
        </Button>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saveStatus === 'saving'}>
          {saveStatus === 'saving' ? 'Saving…' : 'Save changes'}
        </Button>
        {saveStatus === 'saved' ? (
          <p role="status" className="text-sm text-green-700">
            Saved!
          </p>
        ) : null}
        {saveStatus === 'error' ? (
          <p role="alert" className="text-sm text-red-700">
            Could not save. Please try again.
          </p>
        ) : null}
      </div>
    </div>
  );
};
