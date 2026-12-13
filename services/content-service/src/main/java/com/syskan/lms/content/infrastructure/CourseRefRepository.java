package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.CourseRef;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CourseRefRepository extends JpaRepository<CourseRef, UUID> {

    /**
     * Loads the course and locks its row until the transaction ends. Every authoring change to a
     * course takes this lock first, so appends and reorders on one course run one at a time.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from CourseRef c where c.courseId = :courseId")
    Optional<CourseRef> findForUpdate(@Param("courseId") UUID courseId);

    /**
     * Creates or updates the local copy of a course from a course event. The update is skipped
     * when the copy already holds a newer change ({@code synced_at} later than {@code syncedAt}).
     *
     * @return 1 if the row was written, 0 if the event was older than the copy
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            INSERT INTO course_ref (course_id, status, trainer_id, synced_at)
            VALUES (:courseId, :status, :trainerId, :syncedAt)
            ON CONFLICT (course_id) DO UPDATE
               SET status = EXCLUDED.status, trainer_id = EXCLUDED.trainer_id, synced_at = EXCLUDED.synced_at,
                   updated_at = now(), version = course_ref.version + 1
             WHERE course_ref.synced_at <= EXCLUDED.synced_at""", nativeQuery = true)
    int upsert(@Param("courseId") UUID courseId, @Param("status") String status, @Param("trainerId") UUID trainerId,
            @Param("syncedAt") Instant syncedAt);
}
