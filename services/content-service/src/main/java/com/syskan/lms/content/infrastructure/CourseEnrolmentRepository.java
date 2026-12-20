package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.CourseEnrolment;
import com.syskan.lms.content.domain.EnrolmentStatus;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CourseEnrolmentRepository extends JpaRepository<CourseEnrolment, CourseEnrolment.Key> {

    Optional<CourseEnrolment> findByCourseIdAndLearnerId(UUID courseId, UUID learnerId);

    /** The learner's enrolments with one of these statuses, most recently changed first. */
    List<CourseEnrolment> findByLearnerIdAndStatusInOrderByUpdatedAtDescCourseIdAsc(UUID learnerId,
            Collection<EnrolmentStatus> statuses);

    /**
     * Inserts or updates the learner's enrolment in the course, unless a newer change is already
     * applied (a row without {@code synced_at} predates the consumer and is always replaced).
     *
     * @return 1 if the row was written, 0 if the change is stale
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            INSERT INTO course_enrolment (course_id, learner_id, status, enrolment_id, synced_at, updated_at)
            VALUES (:courseId, :learnerId, :status, :enrolmentId, :syncedAt, now())
            ON CONFLICT (course_id, learner_id) DO UPDATE
               SET status = EXCLUDED.status, enrolment_id = EXCLUDED.enrolment_id,
                   synced_at = EXCLUDED.synced_at, updated_at = now()
             WHERE course_enrolment.synced_at IS NULL OR course_enrolment.synced_at <= EXCLUDED.synced_at""",
            nativeQuery = true)
    int upsert(@Param("courseId") UUID courseId, @Param("learnerId") UUID learnerId, @Param("status") String status,
            @Param("enrolmentId") UUID enrolmentId, @Param("syncedAt") Instant syncedAt);
}
