package com.syskan.lms.course.application;

import com.syskan.lms.course.api.dto.CourseRequest;
import com.syskan.lms.course.common.BadRequestException;
import com.syskan.lms.course.common.ForbiddenException;
import com.syskan.lms.course.common.NotFoundException;
import com.syskan.lms.course.domain.Course;
import com.syskan.lms.course.infrastructure.CourseRepository;
import com.syskan.lms.course.infrastructure.OutboxWriter;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class CatalogueService {
    private static final Set<String> LEVELS = Set.of("BEGINNER", "INTERMEDIATE", "ADVANCED");
    private final CourseRepository courses;
    private final JdbcTemplate jdbc;
    private final OutboxWriter outbox;

    public CatalogueService(CourseRepository courses, JdbcTemplate jdbc, OutboxWriter outbox) {
        this.courses = courses;
        this.jdbc = jdbc;
        this.outbox = outbox;
    }

    public Page<Course> search(String query, UUID categoryId, String level, Pageable pageable) {
        Specification<Course> filters = (root, criteria, builder) ->
                builder.equal(root.get("status"), Course.Status.PUBLISHED);
        if (query != null && !query.isBlank()) {
            String term = query.strip().toLowerCase(Locale.ROOT)
                    .replace("!", "!!").replace("%", "!%").replace("_", "!_");
            filters = filters.and((root, criteria, builder) ->
                    builder.like(builder.lower(root.get("title")), "%" + term + "%", '!'));
        }
        if (categoryId != null) {
            filters = filters.and((root, criteria, builder) ->
                    builder.equal(root.get("categoryId"), categoryId));
        }
        if (level != null && !level.isBlank()) {
            String normalizedLevel = normalizeLevel(level);
            filters = filters.and((root, criteria, builder) ->
                    builder.equal(root.get("level"), normalizedLevel));
        }
        return courses.findAll(filters, pageable);
    }

    public Page<Course> manage(UUID caller, boolean admin, Pageable pageable) {
        if (admin) {
            return courses.findAll(pageable);
        }
        return courses.findAll((root, criteria, builder) -> builder.equal(root.get("trainerId"), caller), pageable);
    }

    public Course get(UUID id, UUID manager, boolean admin) {
        return courses.findById(id).filter(course -> course.getStatus() == Course.Status.PUBLISHED
                        || admin || course.getTrainerId().equals(manager))
                .orElseThrow(() -> new NotFoundException("Course not found"));
    }

    @Transactional
    public Course create(UUID trainerId, CourseRequest request) {
        checkCategory(request.categoryId());
        return courses.save(new Course(trainerId, request.categoryId(), request.title().strip(),
                request.description().strip(), normalizeLevel(request.level())));
    }

    @Transactional
    public Course update(UUID id, UUID caller, boolean admin, CourseRequest request) {
        Course course = ownedCourse(id, caller, admin);
        checkCategory(request.categoryId());
        course.edit(request.categoryId(), request.title().strip(), request.description().strip(),
                normalizeLevel(request.level()));
        return course;
    }

    @Transactional
    public Course publish(UUID id, UUID caller, boolean admin) {
        Course course = ownedCourse(id, caller, admin);
        course.publish();
        recordEvent(course, "CoursePublished");
        return course;
    }

    @Transactional
    public Course archive(UUID id, UUID caller, boolean admin) {
        Course course = ownedCourse(id, caller, admin);
        course.archive();
        recordEvent(course, "CourseArchived");
        return course;
    }

    private void recordEvent(Course course, String eventType) {
        outbox.append("Course", course.getId(), eventType, 1, course.getId().toString(),
                Map.of("courseId", course.getId(), "trainerId", course.getTrainerId(),
                        "status", course.getStatus().name(), "title", course.getTitle()));
    }

    private Course ownedCourse(UUID id, UUID caller, boolean admin) {
        Course course = courses.findLockedById(id)
                .orElseThrow(() -> new NotFoundException("Course not found"));
        if (!admin && !course.getTrainerId().equals(caller)) {
            throw new ForbiddenException("Only the course owner or an administrator can manage it");
        }
        return course;
    }

    private void checkCategory(UUID categoryId) {
        if (categoryId != null && !Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM categories WHERE id = ?)", Boolean.class, categoryId))) {
            throw new BadRequestException("Category not found");
        }
    }

    private static String normalizeLevel(String level) {
        String normalized = level.strip().toUpperCase(Locale.ROOT);
        if (!LEVELS.contains(normalized)) {
            throw new BadRequestException("Course level must be BEGINNER, INTERMEDIATE, or ADVANCED");
        }
        return normalized;
    }
}
