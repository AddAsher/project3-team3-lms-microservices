import type { LessonFormValues } from '../types/content';

export type LessonErrors = {
  title?: string;
  resourceUrl?: string;
  durationMinutes?: string;
};

// Checks the lesson form. Returns a warning for each box that is wrong; {} means all good.
export const validateLesson = (values: LessonFormValues): LessonErrors => {
  const errors: LessonErrors = {};

  if (values.title.trim() === '') {
    errors.title = 'Title is required';
  }

  if (values.resourceUrl.trim() === '') {
    errors.resourceUrl = 'URL is required';
  } else if (!/^https?:\/\/\S+$/i.test(values.resourceUrl.trim())) {
    errors.resourceUrl = 'URL must start with http:// or https://';
  }

  if (values.durationMinutes.trim() !== '') {
    const minutes = Number(values.durationMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0) {
      errors.durationMinutes = 'Duration must be a positive whole number';
    }
  }

  return errors;
};
