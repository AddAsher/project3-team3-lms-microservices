package com.syskan.lms.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.notification.security.SecurityConfig;
import com.syskan.lms.notification.support.AbstractIntegrationTest;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Notifications list/mark-read and the admin summary, against the real database. */
class NotificationFlowIntegrationTest extends AbstractIntegrationTest {
    @Autowired JdbcTemplate jdbc;

    @Test
    void learnerSeesOwnNotificationsNewestFirstAndCanMarkRead() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID older = insert(learner, "ENROLLMENT", "Enrolment confirmed", "2026-12-01T09:00:00Z");
        UUID newer = insert(learner, "ASSESSMENT", "Quiz graded", "2026-12-02T09:00:00Z");
        insert(UUID.randomUUID(), "ENROLLMENT", "Someone else's", "2026-12-03T09:00:00Z");

        mockMvc.perform(get("/api/v1/notifications").with(as(learner, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(newer.toString()))
                .andExpect(jsonPath("$[0].read").value(false))
                .andExpect(jsonPath("$[1].id").value(older.toString()));

        mockMvc.perform(patch("/api/v1/notifications/" + newer + "/read").with(as(learner, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(newer.toString()))
                .andExpect(jsonPath("$.read").value(true));

        // Marking read again is idempotent, and another user's notification is a 404.
        mockMvc.perform(patch("/api/v1/notifications/" + newer + "/read").with(as(learner, "LEARNER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.read").value(true));
        mockMvc.perform(patch("/api/v1/notifications/" + older + "/read")
                        .with(as(UUID.randomUUID(), "LEARNER")))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/notifications")).andExpect(status().isUnauthorized());
    }

    @Test
    void summaryIsAdminOnlyAndCountsNotifications() throws Exception {
        UUID learner = UUID.randomUUID();
        insert(learner, "ENROLLMENT", "Enrolment confirmed", "2026-12-01T09:00:00Z");
        insert(learner, "COURSE_COMPLETION", "Course completed", "2026-12-04T09:00:00Z");

        mockMvc.perform(get("/api/v1/admin/reports/summary").with(as(learner, "LEARNER")))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/reports/summary").with(as(UUID.randomUUID(), "ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCourses").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.totalLearningContent").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.totalEnrollments").isNumber())
                .andExpect(jsonPath("$.completedCourses").isNumber())
                .andExpect(jsonPath("$.activeLearners").isNumber())
                .andExpect(jsonPath("$.courseCompletionRate").isNumber());
    }

    @Test
    void summaryDoesNotCountRejectionsTrainersOrAccountNotices() throws Exception {
        String before = summary();
        insert(UUID.randomUUID(), "ENROLLMENT_REJECTED", "Not accepted", "2026-12-05T09:00:00Z");
        insert(UUID.randomUUID(), "REVIEW", "A learner left a review", "2026-12-05T09:00:00Z");
        insert(UUID.randomUUID(), "ACCOUNT", "Roles changed", "2026-12-05T09:00:00Z");
        assertThat(summary()).isEqualTo(before);
    }

    private String summary() throws Exception {
        return mockMvc.perform(get("/api/v1/admin/reports/summary").with(as(UUID.randomUUID(), "ADMIN")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private UUID insert(UUID recipient, String type, String message, String createdAt) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO notifications (id, recipient_id, type, message, created_at) "
                        + "VALUES (?, ?, ?, ?, ?)",
                id, recipient, type, message, Timestamp.from(Instant.parse(createdAt)));
        return id;
    }

    private static RequestPostProcessor as(UUID user, String role) {
        return jwt().jwt(token -> token.subject(user.toString())
                        .claim(SecurityConfig.ROLES_CLAIM, List.of(role)))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }
}
