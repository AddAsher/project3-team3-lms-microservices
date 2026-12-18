import { enrollmentService, EnrollmentServiceError } from './enrollmentService';

describe('enrollmentService mock', () => {
  beforeEach(() => localStorage.clear());

  test('creates an enrollment for a published course and lists it for the learner', async () => {
    const created = await enrollmentService.enroll(2, '00000000-0000-4000-8000-000000000008');

    expect(created).toMatchObject({
      learnerId: '00000000-0000-4000-8000-000000000008',
      courseId: 2,
      status: 'ENROLLED',
    });
    expect(
      await enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).toContainEqual(created);
    expect(
      await enrollmentService.hasActiveEnrollment('00000000-0000-4000-8000-000000000008', 2),
    ).toBe(true);
  });

  test('rejects duplicate enrollment', async () => {
    await expect(
      enrollmentService.enroll(1, '00000000-0000-4000-8000-000000000008'),
    ).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_ENROLLMENT',
    });
  });

  test('rejects enrollment in a draft course', async () => {
    await expect(
      enrollmentService.enroll(4, '00000000-0000-4000-8000-000000000008'),
    ).rejects.toBeInstanceOf(EnrollmentServiceError);
    await expect(
      enrollmentService.enroll(4, '00000000-0000-4000-8000-000000000008'),
    ).rejects.toMatchObject({
      status: 400,
      code: 'COURSE_NOT_PUBLISHED',
    });
  });

  test('allows completed learners to reopen course content but not submit a new enrollment', async () => {
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 2,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 2,
          status: 'COMPLETED',
          lastEnrolledAt: new Date().toISOString(),
        },
      ]),
    );

    expect(await enrollmentService.hasCourseAccess('00000000-0000-4000-8000-000000000008', 2)).toBe(
      true,
    );
    expect(
      await enrollmentService.hasActiveEnrollment('00000000-0000-4000-8000-000000000008', 2),
    ).toBe(false);
    await expect(
      enrollmentService.enroll(2, '00000000-0000-4000-8000-000000000008'),
    ).rejects.toMatchObject({
      code: 'DUPLICATE_ENROLLMENT',
    });
  });

  test('allows an active enrollment to be ended and later reused for re-enrollment', async () => {
    const active = await enrollmentService.enroll(2, '00000000-0000-4000-8000-000000000008');
    const ended = await enrollmentService.unenroll(
      active.id,
      '00000000-0000-4000-8000-000000000008',
    );
    expect(ended.status).toBe('UNENROLLED');
    expect(
      await enrollmentService.hasActiveEnrollment('00000000-0000-4000-8000-000000000008', 2),
    ).toBe(false);

    const reEnrolled = await enrollmentService.enroll(2, '00000000-0000-4000-8000-000000000008');
    expect(reEnrolled.id).toBe(active.id);
    expect(reEnrolled.status).toBe('ENROLLED');
  });

  test('does not let a learner end someone else’s enrollment', async () => {
    await expect(
      enrollmentService.unenroll(1, '00000000-0000-4000-8000-000000000999'),
    ).rejects.toMatchObject({
      status: 404,
      code: 'ENROLLMENT_NOT_FOUND',
    });
  });

  test('rejects malformed saved data and invalid enrollment records', async () => {
    localStorage.setItem('lms-enrollments', '{');
    await expect(
      enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow();

    localStorage.setItem('lms-enrollments', JSON.stringify({ id: 1 }));
    await expect(
      enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('Saved enrollment data is invalid.');

    localStorage.setItem('lms-enrollments', JSON.stringify([null]));
    await expect(
      enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('Saved enrollment data is invalid.');
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 1,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 2,
          lastEnrolledAt: 'today',
        },
      ]),
    );
    await expect(
      enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('Saved enrollment data is invalid.');

    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 1,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 2,
          status: 'UNKNOWN',
          lastEnrolledAt: 'today',
        },
      ]),
    );
    await expect(
      enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('Saved enrollment data is invalid.');
  });

  test('rejects ending an enrollment that is not active', async () => {
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 2,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 2,
          status: 'COMPLETED',
          lastEnrolledAt: new Date().toISOString(),
        },
      ]),
    );

    await expect(
      enrollmentService.unenroll(2, '00000000-0000-4000-8000-000000000008'),
    ).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_ENROLLMENT_STATE',
    });
    expect(
      await enrollmentService.hasCourseAccess('00000000-0000-4000-8000-000000000008', 999),
    ).toBe(false);
  });
});
