package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.CourseEnrolment;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CourseEnrolmentRepository extends JpaRepository<CourseEnrolment, CourseEnrolment.Key> {

    Optional<CourseEnrolment> findByCourseIdAndLearnerId(UUID courseId, UUID learnerId);
}
