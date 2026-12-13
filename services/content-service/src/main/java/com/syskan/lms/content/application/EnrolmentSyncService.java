package com.syskan.lms.content.application;

import com.syskan.lms.content.infrastructure.CourseEnrolmentRepository;
import com.syskan.lms.content.infrastructure.ProcessedEvents;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps content-service's local copy of each learner's enrolment in step with
 * enrolment-assessment-service. {@link CourseAccess} reads only this copy to decide whether a
 * learner may read a course's lessons and record progress.
 *
 * <p>Same guarantees as {@link CourseSyncService}: each event is applied once, and an event older
 * than the copy is recorded but not applied.
 */
@Service
public class EnrolmentSyncService {

    private static final Logger log = LoggerFactory.getLogger(EnrolmentSyncService.class);

    private final ProcessedEvents processed;
    private final CourseEnrolmentRepository enrolments;

    public EnrolmentSyncService(ProcessedEvents processed, CourseEnrolmentRepository enrolments) {
        this.processed = processed;
        this.enrolments = enrolments;
    }

    @Transactional
    public SyncResult apply(EnrolmentChange change) {
        if (!processed.markProcessed(change.eventId(), change.eventType())) {
            log.debug("Skipping {} {}: already processed", change.eventType(), change.eventId());
            return SyncResult.DUPLICATE;
        }
        int updated = enrolments.upsert(change.courseId(), change.learnerId(), change.status().name(),
                change.enrolmentId(), change.occurredAt());
        if (updated == 0) {
            log.info("Ignoring {} {} for learner {} in course {}: a newer change is already applied",
                    change.eventType(), change.eventId(), change.learnerId(), change.courseId());
            return SyncResult.STALE;
        }
        return SyncResult.APPLIED;
    }
}
