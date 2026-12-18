import { useState, type FormEvent } from 'react';
import { toApiError } from '../../../api/errors';
import { liveCourseService } from '../../../services/liveCourseService';

export function CourseCategoryForm() {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const category = name.trim();
    if (saving || !category) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const saved = await liveCourseService.createCategory(category);
      setName('');
      setMessage(`Category “${saved}” added.`);
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="lms-card course-category-panel" aria-labelledby="course-categories-heading">
      <h2 id="course-categories-heading">Course Categories</h2>
      <form className="course-category-form" onSubmit={(event) => void submit(event)}>
        <div className="course-category-field">
          <label htmlFor="new-course-category">Category name</label>
          <input
            id="new-course-category"
            className="lms-input"
            maxLength={100}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <button className="lms-btn lms-btn-primary" type="submit" disabled={saving || !name.trim()}>
          Add Category
        </button>
      </form>
      {message && (
        <p className="course-category-result" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="course-category-result" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
