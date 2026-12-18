import { useId, useState, type FormEvent } from 'react';
import type { LessonDraft, LessonFormValues, LessonType } from '../../../types/content';
import { validateLesson, type LessonErrors } from '../../../utils/validateLesson';
import { FormField } from '../../molecules/FormField/FormField';
import { Label } from '../../atoms/Label/Label';
import { Select } from '../../atoms/Select/Select';
import { Button } from '../../atoms/Button/Button';

type LessonFormProps = {
  onSubmit: (lesson: LessonDraft) => void;
};

const lessonTypes: LessonType[] = ['VIDEO', 'ARTICLE', 'PDF', 'LINK'];

const emptyForm: LessonFormValues = {
  title: '',
  lessonType: 'VIDEO',
  resourceUrl: '',
  durationMinutes: '',
  description: '',
  required: true,
};

// The "Add a lesson" form. Checks the answers, then hands the new lesson to onSubmit.
export const LessonForm = ({ onSubmit }: LessonFormProps) => {
  const [values, setValues] = useState<LessonFormValues>(emptyForm);
  const [errors, setErrors] = useState<LessonErrors>({});
  const lessonTypeId = useId();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); // stop the browser from reloading the page

    const foundErrors = validateLesson(values);
    setErrors(foundErrors);
    if (Object.keys(foundErrors).length > 0) {
      return; // something is wrong, so don't save
    }

    onSubmit({
      title: values.title.trim(),
      lessonType: values.lessonType,
      resourceUrl: values.resourceUrl.trim(),
      durationMinutes: values.durationMinutes ? Number(values.durationMinutes) : undefined,
      description: values.description.trim() || undefined,
      required: values.required,
    });
    setValues(emptyForm); // clear the form for the next lesson
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3">
      <h2 className="font-semibold text-gray-900">Add a lesson</h2>
      <FormField
        label="Title"
        value={values.title}
        onChange={(e) => setValues({ ...values, title: e.target.value })}
        error={errors.title}
      />
      <div className="space-y-1">
        <Label htmlFor={lessonTypeId}>Lesson type</Label>
        <Select
          id={lessonTypeId}
          className="w-full"
          value={values.lessonType}
          onChange={(e) => setValues({ ...values, lessonType: e.target.value as LessonType })}
        >
          {lessonTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </Select>
      </div>
      <FormField
        label="URL"
        type="url"
        value={values.resourceUrl}
        onChange={(e) => setValues({ ...values, resourceUrl: e.target.value })}
        error={errors.resourceUrl}
      />
      <FormField
        label="Duration (minutes)"
        type="number"
        value={values.durationMinutes}
        onChange={(e) => setValues({ ...values, durationMinutes: e.target.value })}
        error={errors.durationMinutes}
      />
      <FormField
        label="Description"
        value={values.description}
        onChange={(e) => setValues({ ...values, description: e.target.value })}
      />
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={values.required}
          onChange={(e) => setValues({ ...values, required: e.target.checked })}
        />
        Required
      </label>
      <Button type="submit">Save lesson</Button>
    </form>
  );
};
