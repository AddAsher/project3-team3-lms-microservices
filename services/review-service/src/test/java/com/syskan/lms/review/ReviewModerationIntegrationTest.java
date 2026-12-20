package com.syskan.lms.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.review.support.AbstractIntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

class ReviewModerationIntegrationTest extends AbstractIntegrationTest {
    @Autowired JdbcTemplate jdbc;

    @Test
    void moderationHidesAndRestoresReviewsAndRecordsOnlyChanges() throws Exception {
        UUID course = UUID.randomUUID();
        UUID admin = UUID.randomUUID();
        UUID first = seedReview(course, 5);
        seedReview(course, 4);
        UUID low = seedReview(course, 1);
        seedReview(UUID.randomUUID(), 1);
        String rating = "/api/v1/courses/" + course + "/rating";
        String listing = "/api/v1/review/courses/" + course + "/reviews";
        String adminListing = "/api/v1/admin/reviews?courseId=" + course;
        String moderation = "/api/v1/admin/reviews/" + low + "/moderation";

        mockMvc.perform(get(rating).with(jwtWithRoles("LEARNER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.reviewCount").value(3))
                .andExpect(jsonPath("$.averageRating").value(3.33));
        mockMvc.perform(patch(moderation).with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"HIDDEN\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch(moderation).with(jwtWithRoles("TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"HIDDEN\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get(adminListing).with(jwtWithRoles("LEARNER")))
                .andExpect(status().isForbidden());

        change(moderation, admin, "HIDDEN").andExpect(status().isOk())
                .andExpect(jsonPath("$.moderationStatus").value("HIDDEN"));
        change(moderation, admin, "HIDDEN").andExpect(status().isOk());
        mockMvc.perform(get(listing).with(jwtWithRoles("LEARNER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[?(@.id == '" + low + "')]").isEmpty());
        mockMvc.perform(get(adminListing).with(actor(admin)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[?(@.id == '" + low + "')].moderationStatus").value("HIDDEN"));
        mockMvc.perform(get(rating).with(jwtWithRoles("TRAINER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.reviewCount").value(2))
                .andExpect(jsonPath("$.averageRating").value(4.5));

        change(moderation, admin, "VISIBLE").andExpect(status().isOk())
                .andExpect(jsonPath("$.moderationStatus").value("VISIBLE"));
        mockMvc.perform(get(rating).with(actor(admin)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.reviewCount").value(3));
        assertThat(jdbc.queryForList("""
                SELECT previous_status || ':' || new_status FROM review_moderation_audit
                WHERE review_id = ? AND actor_id = ?
                """, String.class, low, admin)).containsExactlyInAnyOrder("VISIBLE:HIDDEN", "HIDDEN:VISIBLE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM review_moderation_audit WHERE review_id = ?",
                Long.class, first)).isZero();
    }

    @Test
    void protectsEndpointsAndHandlesInvalidAndEmptyResults() throws Exception {
        UUID course = UUID.randomUUID();
        UUID admin = UUID.randomUUID();
        UUID review = seedReview(course, 5);
        String moderation = "/api/v1/admin/reviews/" + review + "/moderation";
        String rating = "/api/v1/courses/" + course + "/rating";
        mockMvc.perform(get(rating)).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/review/courses/" + course + "/reviews"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(patch(moderation).contentType(MediaType.APPLICATION_JSON)
                .content("{\"status\":\"HIDDEN\"}")).andExpect(status().isUnauthorized());
        change(moderation, admin, "DELETED").andExpect(status().isBadRequest());
        mockMvc.perform(patch(moderation).with(actor(admin))
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
        mockMvc.perform(patch(moderation).with(jwtWithRoles("ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"HIDDEN\"}"))
                .andExpect(status().isForbidden());
        change("/api/v1/admin/reviews/" + UUID.randomUUID() + "/moderation", admin, "HIDDEN")
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/courses/" + UUID.randomUUID() + "/rating")
                .with(jwtWithRoles("LEARNER"))).andExpect(status().isNotFound());
        change(moderation, admin, "HIDDEN").andExpect(status().isOk());
        mockMvc.perform(get(rating).with(jwtWithRoles("LEARNER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.averageRating").isEmpty());
    }

    @Test
    void reviewedCoursesAppearAfterFirstReviewAndRemainAfterHiding() throws Exception {
        UUID course = UUID.randomUUID();
        UUID admin = UUID.randomUUID();
        String path = "/api/v1/admin/reviews/courses";
        String match = "$[?(@.courseId == '" + course + "')]";
        jdbc.update("INSERT INTO eligibility_projection VALUES (?, ?, ?, now())",
                UUID.randomUUID(), UUID.randomUUID(), course);

        mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
        mockMvc.perform(get(path).with(jwtWithRoles("LEARNER"))).andExpect(status().isForbidden());
        mockMvc.perform(get(path).with(actor(admin))).andExpect(status().isOk())
                .andExpect(jsonPath(match).isEmpty());

        UUID review = seedReview(course, 4);
        mockMvc.perform(get(path).with(actor(admin))).andExpect(status().isOk())
                .andExpect(jsonPath(match + ".reviewCount").value(1));
        UUID second = seedReview(course, 5);
        change("/api/v1/admin/reviews/" + review + "/moderation", admin, "HIDDEN")
                .andExpect(status().isOk());
        change("/api/v1/admin/reviews/" + second + "/moderation", admin, "HIDDEN")
                .andExpect(status().isOk());
        mockMvc.perform(get(path).with(actor(admin))).andExpect(status().isOk())
                .andExpect(jsonPath(match).isNotEmpty())
                .andExpect(jsonPath(match + ".reviewCount").value(2));
    }

    private UUID seedReview(UUID course, int rating) {
        UUID enrolment = UUID.randomUUID();
        UUID review = UUID.randomUUID();
        jdbc.update("INSERT INTO eligibility_projection VALUES (?, ?, ?, now())",
                enrolment, UUID.randomUUID(), course);
        jdbc.update("""
                INSERT INTO reviews (id, enrolment_id, rating, comment, created_at)
                VALUES (?, ?, ?, 'Helpful course', now())
                """, review, enrolment, rating);
        return review;
    }

    private static RequestPostProcessor actor(UUID admin) {
        return jwt().jwt(token -> token.subject(admin.toString()))
                .authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }

    private org.springframework.test.web.servlet.ResultActions change(String path, UUID admin, String value)
            throws Exception {
        return mockMvc.perform(patch(path).with(actor(admin))
                .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"" + value + "\"}"));
    }
}
