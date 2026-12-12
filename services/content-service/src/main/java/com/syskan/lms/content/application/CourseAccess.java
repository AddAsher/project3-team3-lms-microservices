package com.syskan.lms.content.application;

import com.syskan.lms.content.common.ConflictException;
import com.syskan.lms.content.common.ForbiddenException;
import com.syskan.lms.content.common.NotFoundException;
import com.syskan.lms.content.domain.CourseEnrolment;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.EnrolmentStatus;
import com.syskan.lms.content.infrastructure.CourseEnrolmentRepository;
import com.syskan.lms.content.infrastructure.CourseRefRepository;
import com.syskan.lms.content.security.Caller;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Access rules for course content, carried over from P2's CourseCheck and EnrollmentCheck:
 * <ul>
 *   <li><b>Edit</b>: an ADMIN, or the TRAINER who owns the course. A trainer gets 403
 *       NOT_COURSE_OWNER for someone else's course and also for a course that doesn't exist, so
 *       trainers can't probe which course ids exist; an admin gets 404 COURSE_NOT_FOUND.
 *       Archived courses are read-only (409 COURSE_ARCHIVED; new in P3).</li>
 *   <li><b>Read</b>: any TRAINER or ADMIN; a LEARNER only with a CONFIRMED or COMPLETED enrolment
 *       (403 ACTIVE_ENROLLMENT_REQUIRED), so a learner who finished a course can still review it.</li>
 *   <li><b>Study</b> (record or read own progress): a LEARNER with such an enrolment.</li>
 * </ul>
 * Enrolments come from the local projection of enrolment events, not from a call to M4.
 */
@Component
public class CourseAccess {

    public static final String NOT_OWNER_CODE = "NOT_COURSE_OWNER";
    public static final String NOT_OWNER_MESSAGE = "You can only edit the content of your own courses";
    public static final String ENROLMENT_CODE = "ACTIVE_ENROLLMENT_REQUIRED";
    public static final String ENROLMENT_MESSAGE = "An active course enrollment is required";

    private final CourseRefRepository courses;
    private final CourseEnrolmentRepository enrolments;

    public CourseAccess(CourseRefRepository courses, CourseEnrolmentRepository enrolments) {
        this.courses = courses;
        this.enrolments = enrolments;
    }

    /** Loads and locks the course for a content change by {@code caller}. Call inside a transaction. */
    public CourseRef forAuthoring(UUID courseId, Caller caller) {
        Optional<CourseRef> found = courses.findForUpdate(courseId);
        CourseRef course;
        if (caller.isAdmin()) {
            course = found.orElseThrow(() -> courseNotFound(courseId));
        } else if (caller.isTrainer() && found.filter(c -> c.isOwnedBy(caller.userId())).isPresent()) {
            course = found.get();
        } else {
            throw new ForbiddenException(NOT_OWNER_CODE, NOT_OWNER_MESSAGE);
        }
        if (course.isArchived()) {
            throw new ConflictException("COURSE_ARCHIVED", "The course is archived; its content is read-only");
        }
        return course;
    }

    /** Loads the course for reading its outline or a lesson. */
    public CourseRef forReading(UUID courseId, Caller caller) {
        if (caller.isAdmin() || caller.isTrainer()) {
            return find(courseId);
        }
        if (caller.isLearner()) {
            return forStudy(courseId, caller);
        }
        throw new ForbiddenException("FORBIDDEN", "Access denied");
    }

    /** Loads the course for a learner recording or reading their own progress. */
    public CourseRef forStudy(UUID courseId, Caller caller) {
        if (!caller.isLearner() || !isEnrolled(courseId, caller.userId())) {
            throw new ForbiddenException(ENROLMENT_CODE, ENROLMENT_MESSAGE);
        }
        return find(courseId);
    }

    private CourseRef find(UUID courseId) {
        return courses.findById(courseId).orElseThrow(() -> courseNotFound(courseId));
    }

    private boolean isEnrolled(UUID courseId, UUID learnerId) {
        return enrolments.findByCourseIdAndLearnerId(courseId, learnerId)
                .map(CourseEnrolment::getStatus)
                .filter(EnrolmentStatus::grantsAccess)
                .isPresent();
    }

    private static NotFoundException courseNotFound(UUID courseId) {
        return new NotFoundException("COURSE_NOT_FOUND", "Course " + courseId + " not found");
    }
}
