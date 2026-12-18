// Shown instead of the lessons when the learner is not enrolled in the course.
export const EnrolmentRequired = () => (
  <section className="rounded-lg border border-yellow-200 bg-yellow-50 p-6">
    <h2 className="text-lg font-semibold text-yellow-900">Enrolment required</h2>
    <p className="mt-1 text-yellow-800">You need to enrol in this course to see its lessons.</p>
  </section>
);
