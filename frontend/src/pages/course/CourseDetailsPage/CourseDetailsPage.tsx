import { useState } from 'react';
import type { Course } from '../../../mocks/mockCourses';
import { CourseCurriculum } from '../../../components/organisms/CourseCurriculum/CourseCurriculum';
import CourseEnrollmentAction from '../../enrollments/CourseEnrollmentAction';
import './CourseDetailsPage.css';
import '../../../styles/components.css';

type CourseDetailsProps = {
  course: Course;
  onBack: () => void;
  learnerId?: number;
};

export default function CourseDetailsPage({ course, onBack, learnerId }: CourseDetailsProps) {
  const [curriculumRevision, setCurriculumRevision] = useState(0);

  return (
    <main className="course-layout details-page">
      <button type="button" className="lms-btn lms-btn-secondary" onClick={onBack}>
        ← Back to Courses
      </button>

      <div className="details-header">
        <div>
          <span className="details-category">{course.category}</span>

          <h1>{course.title}</h1>
          <p>{course.summary}</p>

          <p>
            <strong>Trainer:</strong> {course.trainer}
          </p>
        </div>

        <span className="details-status">{course.status}</span>
      </div>

      <section className="details-card">
        <h2>Course Description</h2>
        <p>{course.description || course.summary}</p>
      </section>

      <section className="details-card">
        <h2>Learning Objectives</h2>
        <p>{course.objectives || 'Objectives not specified.'}</p>
      </section>

      <section className="details-card">
        <h2>Prerequisites</h2>
        <p>{course.prerequisites || 'No prerequisites specified.'}</p>
      </section>

      <section className="details-card">
        <h2>Course Curriculum</h2>
        {/* M3 (Learning Content) fills this section: modules, lessons and "Start learning". */}
        <CourseCurriculum
          key={`${course.id}:${learnerId}:${curriculumRevision}`}
          courseId={course.id}
          courseTitle={course.title}
        />
      </section>

      <CourseEnrollmentAction
        courseId={course.id}
        courseTitle={course.title}
        learnerId={learnerId}
        onEnrollmentChange={() => setCurriculumRevision((revision) => revision + 1)}
      />
    </main>
  );
}
