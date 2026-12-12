package com.syskan.lms.course.infrastructure;

import com.syskan.lms.course.domain.Course;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;

public interface CourseRepository extends JpaRepository<Course, UUID>, JpaSpecificationExecutor<Course> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Course> findLockedById(UUID id);
}
