package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.CourseRef;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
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
}
