package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.CourseModule;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CourseModuleRepository extends JpaRepository<CourseModule, UUID> {

    List<CourseModule> findByCourseIdOrderByPosition(UUID courseId);

    long countByCourseId(UUID courseId);
}
