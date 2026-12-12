package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.Lesson;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** A course's modules in order, each with its lessons in order. */
public record CourseOutline(CourseRef course, List<CourseModule> modules, Map<UUID, List<Lesson>> lessonsByModule) {

    public List<Lesson> lessonsOf(UUID moduleId) {
        return lessonsByModule.getOrDefault(moduleId, List.of());
    }
}
