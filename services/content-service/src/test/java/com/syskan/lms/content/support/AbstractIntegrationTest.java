package com.syskan.lms.content.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Base for integration tests: full context, real Postgres, MockMvc, clean tables per test. */
@SpringBootTest
@ActiveProfiles("test")
@AutoConfigureMockMvc
@Import(PostgresTestcontainer.class)
public abstract class AbstractIntegrationTest {

    @Autowired
    protected MockMvc mvc;

    @Autowired
    protected JdbcTemplate jdbc;

    @BeforeEach
    void cleanDatabase() {
        jdbc.execute("TRUNCATE outbox, lesson_progress, lesson, course_module, course_ref, course_enrolment CASCADE");
    }

    /** A request authenticated as {@code userId} with the given roles (ADMIN, TRAINER, LEARNER). */
    protected static RequestPostProcessor as(UUID userId, String... roles) {
        return jwt()
                .jwt(j -> j.subject(userId.toString()).claim("roles", Arrays.asList(roles)))
                .authorities(Arrays.stream(roles)
                        .<GrantedAuthority>map(r -> new SimpleGrantedAuthority("ROLE_" + r))
                        .toList());
    }

    /** Inserts a course into the local course copy, as the course-events consumer will. */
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

    /** Inserts an enrolment into the local projection, as the enrolment-events consumer will. */
    protected void givenEnrolment(UUID courseId, UUID learnerId, String status) {
        jdbc.update("INSERT INTO course_enrolment (course_id, learner_id, status) VALUES (?, ?, ?)",
                courseId, learnerId, status);
    }
}
