package com.syskan.lms.content.application;

import com.syskan.lms.content.infrastructure.CourseRefRepository;
import com.syskan.lms.content.infrastructure.ProcessedEvents;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps content-service's local copy of each course (status and owning trainer) in step with
 * course-service. The access rules in {@link CourseAccess} read only this copy, so content-service
 * never calls course-service while serving a request.
 *
 * <ul>
 *   <li>Each event is applied once: its id goes into {@code processed_events} in the same
 *       transaction as the change, so a redelivered event changes nothing.</li>
 *   <li>An event older than the copy is recorded but not applied, so a late event can't undo a
 *       newer one.</li>
 * </ul>
 */
@Service
public class CourseSyncService {

    private static final Logger log = LoggerFactory.getLogger(CourseSyncService.class);

    /** What happened to an event. */
    public enum Result { APPLIED, DUPLICATE, STALE }

    private final ProcessedEvents processed;
    private final CourseRefRepository courses;

    public CourseSyncService(ProcessedEvents processed, CourseRefRepository courses) {
        this.processed = processed;
        this.courses = courses;
    }

    @Transactional
    public Result apply(CourseChange change) {
        if (!processed.markProcessed(change.eventId(), change.eventType())) {
            log.debug("Skipping {} {}: already processed", change.eventType(), change.eventId());
            return Result.DUPLICATE;
        }
        int updated = courses.upsert(change.courseId(), change.status().name(), change.trainerId(),
                change.occurredAt());
        if (updated == 0) {
            log.info("Ignoring {} {} for course {}: a newer change is already applied", change.eventType(),
                    change.eventId(), change.courseId());
            return Result.STALE;
        }
        return Result.APPLIED;
    }
}
