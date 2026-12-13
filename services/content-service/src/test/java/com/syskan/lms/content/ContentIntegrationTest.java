package com.syskan.lms.content;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;

import com.syskan.lms.content.security.SecurityConfig;
import com.syskan.lms.content.support.AbstractIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * Base for content-service integration tests: the template's {@link AbstractIntegrationTest}
 * (real Postgres, MockMvc, shared context) plus content-specific helpers and clean tables per test.
 */
public abstract class ContentIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    protected JdbcTemplate jdbc;

    @BeforeEach
    void cleanDatabase() {
        jdbc.execute("TRUNCATE outbox, processed_events, lesson_progress, lesson, course_module, course_ref, "
                + "course_enrolment CASCADE");
    }

    /** A request authenticated as {@code userId} with the given roles (ADMIN, TRAINER, LEARNER). */
    protected static RequestPostProcessor as(UUID userId, String... roles) {
        return jwt()
                .jwt(j -> j.subject(userId.toString()).claim(SecurityConfig.ROLES_CLAIM, Arrays.asList(roles)))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }

    /** Inserts a course into the local course copy, as the course-events consumer does. */
    protected UUID givenCourse(String status, UUID trainerId) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO course_ref (course_id, status, trainer_id, synced_at) VALUES (?, ?, ?, ?)",
                id, status, trainerId, Timestamp.from(Instant.now()));
        return id;
    }

    /** Inserts a module directly, bypassing the API. */
    protected UUID givenModule(UUID courseId, int position) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO course_module (id, course_id, position, title) VALUES (?, ?, ?, ?)",
                id, courseId, position, "Module " + position);
        return id;
    }

    /** Inserts a lesson directly, bypassing the API. */
    protected UUID givenLesson(UUID moduleId, int position, boolean required) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO lesson (id, module_id, position, title, lesson_type, resource_url, duration_minutes,
                                    body_text, required)
                VALUES (?, ?, ?, ?, 'VIDEO', ?, 10, ?, ?)""",
                id, moduleId, position, "Lesson " + position, "https://example.com/" + position,
                "Body " + position, required);
        return id;
    }

    /** Inserts an enrolment into the local projection, as the enrolment-events consumer does. */
    protected void givenEnrolment(UUID courseId, UUID learnerId, String status) {
        jdbc.update("INSERT INTO course_enrolment (course_id, learner_id, status) VALUES (?, ?, ?)",
                courseId, learnerId, status);
    }
}
