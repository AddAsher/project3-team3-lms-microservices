package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.LessonProgress;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LessonProgressRepository extends JpaRepository<LessonProgress, UUID> {

    Optional<LessonProgress> findByLearnerIdAndLessonId(UUID learnerId, UUID lessonId);

    List<LessonProgress> findByLearnerIdAndLessonIdIn(UUID learnerId, Collection<UUID> lessonIds);
}
