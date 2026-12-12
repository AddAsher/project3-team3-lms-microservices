package com.syskan.lms.content.application;

import com.syskan.lms.content.common.ConflictException;
import com.syskan.lms.content.common.ForbiddenException;
import com.syskan.lms.content.common.NotFoundException;
import com.syskan.lms.content.domain.CourseEnrolment;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.infrastructure.CourseEnrolmentRepository;
import com.syskan.lms.content.infrastructure.CourseRefRepository;
import com.syskan.lms.content.security.Caller;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Access rules for course content (HLD §4.9):
 * <ul>
 *   <li>Author: ADMIN, or the TRAINER who owns the course. Archived courses are read-only.</li>
 *   <li>Read: ADMIN, the owning TRAINER, or a LEARNER whose enrolment is CONFIRMED or COMPLETED.</li>
 * </ul>
 */
@Component
public class CourseAccess {

    private final CourseRefRepository courses;
    private final CourseEnrolmentRepository enrolments;

    public CourseAccess(CourseRefRepository courses, CourseEnrolmentRepository enrolments) {
        this.courses = courses;
        this.enrolments = enrolments;
    }

    /** Loads and locks the course for a content change by {@code caller}. Call inside a transaction. */
    public CourseRef forAuthoring(UUID courseId, Caller caller) {
        CourseRef course = courses.findForUpdate(courseId).orElseThrow(() -> courseNotFound(courseId));
        if (!caller.isAdmin() && !(caller.isTrainer() && course.isOwnedBy(caller.userId()))) {
            throw new ForbiddenException("FORBIDDEN", "Only the course owner or an admin can change its content");
        }
        if (course.isArchived()) {
            throw new ConflictException("COURSE_ARCHIVED", "The course is archived; its content is read-only");
        }
        return course;
    }

    /** Loads the course for reading by {@code caller}. */
    public CourseRef forReading(UUID courseId, Caller caller) {
        CourseRef course = courses.findById(courseId).orElseThrow(() -> courseNotFound(courseId));
        if (caller.isAdmin()
                || (caller.isTrainer() && course.isOwnedBy(caller.userId()))
                || (caller.isLearner() && isEnrolled(courseId, caller.userId()))) {
            return course;
        }
        throw new ForbiddenException("FORBIDDEN", "Only enrolled learners, the course owner or an admin can read this content");
    }

    /**
     * Loads the course for studying by {@code caller}: recording progress or reading one's own
     * progress. Only a LEARNER with a CONFIRMED or COMPLETED enrolment qualifies; owning the
     * course or being an admin does not.
     */
    public CourseRef forStudy(UUID courseId, Caller caller) {
        CourseRef course = courses.findById(courseId).orElseThrow(() -> courseNotFound(courseId));
        if (caller.isLearner() && isEnrolled(courseId, caller.userId())) {
            return course;
        }
        throw new ForbiddenException("FORBIDDEN", "Only learners enrolled in this course can record progress");
    }

    private boolean isEnrolled(UUID courseId, UUID learnerId) {
        return enrolments.findByCourseIdAndLearnerId(courseId, learnerId)
                .map(CourseEnrolment::getStatus)
                .filter(s -> s.grantsAccess())
                .isPresent();
    }

    private static NotFoundException courseNotFound(UUID courseId) {
        return new NotFoundException("COURSE_NOT_FOUND", "Course " + courseId + " not found");
    }
}
