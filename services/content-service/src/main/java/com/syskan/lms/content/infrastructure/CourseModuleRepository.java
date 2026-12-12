package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.CourseModule;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CourseModuleRepository extends JpaRepository<CourseModule, UUID> {

    /** A course's active modules, in order. */
    List<CourseModule> findByCourseIdAndActiveTrueOrderByPosition(UUID courseId);

    Optional<CourseModule> findByIdAndActiveTrue(UUID id);
}
