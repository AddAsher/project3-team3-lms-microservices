package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.Lesson;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LessonRepository extends JpaRepository<Lesson, UUID> {

    List<Lesson> findByModuleIdOrderByPosition(UUID moduleId);

    List<Lesson> findByModuleIdInOrderByPosition(Collection<UUID> moduleIds);

    long countByModuleId(UUID moduleId);
}
