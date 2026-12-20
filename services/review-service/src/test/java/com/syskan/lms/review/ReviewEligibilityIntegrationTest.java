package com.syskan.lms.review;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.review.support.AbstractIntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

class ReviewEligibilityIntegrationTest extends AbstractIntegrationTest {
    @Autowired JdbcTemplate jdbc;

    @Test
    void listsOnlyTheAuthenticatedLearnersCompletedEnrolments() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID enrolment = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        jdbc.update("INSERT INTO eligibility_projection VALUES (?, ?, ?, now())", enrolment, learner, course);
        jdbc.update("INSERT INTO eligibility_projection VALUES (?, ?, ?, now())",
                UUID.randomUUID(), UUID.randomUUID(), course);
        String path = "/api/v1/review/eligible-enrolments";
        mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
        mockMvc.perform(get(path).with(jwtWithRoles("ADMIN"))).andExpect(status().isForbidden());
        mockMvc.perform(get(path).with(jwtWithRoles("LEARNER"))).andExpect(status().isForbidden());
        mockMvc.perform(get(path).with(jwt().jwt(token -> token.subject(learner.toString()))
                        .authorities(new SimpleGrantedAuthority("ROLE_LEARNER"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(enrolment.toString()))
                .andExpect(jsonPath("$[0].courseId").value(course.toString()));
    }
}
