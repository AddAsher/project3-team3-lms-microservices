import { validateLesson } from './validateLesson';
import type { LessonFormValues } from '../types/content';

const good: LessonFormValues = {
  title: 'Variables',
  lessonType: 'VIDEO',
  resourceUrl: 'https://example.com/variables',
  durationMinutes: '10',
  description: '',
  required: true,
};

describe('validateLesson', () => {
  test('returns no errors for a good lesson', () => {
    expect(validateLesson(good)).toEqual({});
  });

  test('allows an empty duration', () => {
    expect(validateLesson({ ...good, durationMinutes: '' })).toEqual({});
  });

  test('allows http as well as https', () => {
    expect(validateLesson({ ...good, resourceUrl: 'http://example.com' })).toEqual({});
  });

  test('needs a title', () => {
    expect(validateLesson({ ...good, title: '   ' }).title).toBe('Title is required');
  });

  test('needs a URL', () => {
    expect(validateLesson({ ...good, resourceUrl: '' }).resourceUrl).toBe('URL is required');
  });

  test.each(['example.com', 'ftp://example.com', 'javascript:alert(1)', 'https://'])(
    'rejects %s as a URL',
    (resourceUrl) => {
      expect(validateLesson({ ...good, resourceUrl }).resourceUrl).toBe(
        'URL must start with http:// or https://',
      );
    },
  );

  test.each(['0', '-5', '2.5', 'ten'])('rejects %s as a duration', (durationMinutes) => {
    expect(validateLesson({ ...good, durationMinutes }).durationMinutes).toBe(
      'Duration must be a positive whole number',
    );
  });
});
