package com.syskan.lms.content.infrastructure;

import com.syskan.lms.content.domain.Lesson;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LessonRepository extends JpaRepository<Lesson, UUID> {

    /** One module's active lessons, in order. */
    List<Lesson> findByModuleIdAndActiveTrueOrderByPosition(UUID moduleId);

    /** The active lessons of several modules at once (a whole course), in order within each. */
    List<Lesson> findByModuleIdInAndActiveTrueOrderByPosition(Collection<UUID> moduleIds);

    Optional<Lesson> findByIdAndActiveTrue(UUID id);
}
