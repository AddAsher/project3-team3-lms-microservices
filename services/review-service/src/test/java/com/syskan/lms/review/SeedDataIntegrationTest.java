package com.syskan.lms.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.review.support.AbstractIntegrationTest;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * The demo eligibility in db/seed/dev/R__seed_eligibility.sql: it can be loaded again without changing
 * anything (Flyway re-runs it whenever the file changes), and learner1 can review the seeded completed course.
 */
class SeedDataIntegrationTest extends AbstractIntegrationTest {
    private static final String LEARNER1 = "00000000-0000-4000-8000-000000000008";
    private static final String ENROLMENT = "00000000-0000-4000-8500-000000000803";
    private static final String DATABASE_ESSENTIALS = "00000000-0000-4000-8100-000000000003";

    @Autowired DataSource dataSource;
    @Autowired JdbcTemplate jdbc;

    @Test
    void learner1CanReviewTheSeededCompletedCourse() throws Exception {
        loadSeed();
        loadSeed();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM eligibility_projection WHERE learner_id = ?::uuid",
                Long.class, LEARNER1)).isEqualTo(1L);

        mockMvc.perform(get("/api/v1/review/eligible-enrolments").with(learner1()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(ENROLMENT))
                .andExpect(jsonPath("$[0].courseId").value(DATABASE_ESSENTIALS));
        mockMvc.perform(post("/api/v1/enrolments/{id}/reviews", ENROLMENT).with(learner1())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rating\":5,\"comment\":\"Clear and helpful\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.courseId").value(DATABASE_ESSENTIALS));
    }

    private void loadSeed() {
        new ResourceDatabasePopulator(new ClassPathResource("db/seed/dev/R__seed_eligibility.sql"))
                .execute(dataSource);
    }

    private static RequestPostProcessor learner1() {
        return jwt().jwt(token -> token.subject(LEARNER1))
                .authorities(new SimpleGrantedAuthority("ROLE_LEARNER"));
    }
}
