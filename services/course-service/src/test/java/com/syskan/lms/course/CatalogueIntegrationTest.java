package com.syskan.lms.course;

import com.syskan.lms.course.security.SecurityConfig;
import com.syskan.lms.course.support.AbstractIntegrationTest;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class CatalogueIntegrationTest extends AbstractIntegrationTest {
    private static final String COURSES = "/api/v1/courses";

    @Test
    void catalogueShowsOnlyPublishedCoursesAndRestrictsChangesToTheOwner() throws Exception {
        RequestPostProcessor owner = trainer();
        String title = "Catalogue " + UUID.randomUUID();
        String body = """
                {"title":"%s","description":"Course material","level":"beginner"}
                """.formatted(title);

        String location = mockMvc.perform(post(COURSES).with(owner)
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andReturn().getResponse().getHeader("Location");

        mockMvc.perform(get(location).with(jwtWithRoles("LEARNER")))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(COURSES + "/manage").with(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
        mockMvc.perform(put(location).with(trainer()).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mockMvc.perform(put(location).with(owner).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());
        mockMvc.perform(patch(location + "/publish").with(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));
        mockMvc.perform(get(COURSES).with(jwtWithRoles("LEARNER")).param("q", title.toUpperCase(java.util.Locale.ROOT))
                .param("level", "beginner").param("sort", "publishedAt,desc").param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].title").value(title));
        mockMvc.perform(patch(location + "/publish").with(owner))
                .andExpect(status().isConflict());
        mockMvc.perform(patch(location + "/archive").with(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ARCHIVED"));
        mockMvc.perform(get(COURSES).with(jwtWithRoles("LEARNER")).param("q", title))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0));
    }

    private static RequestPostProcessor trainer() {
        String id = UUID.randomUUID().toString();
        return jwt().jwt(token -> token.subject(id).claim(SecurityConfig.ROLES_CLAIM, List.of("TRAINER")))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        "page, -1", "size, 0", "size, 101", "sort, title", "sort, 'unknown,asc'", "sort, 'title,sideways'"
    })
    void rejectsInvalidCatalogueParameters(String name, String value) throws Exception {
        mockMvc.perform(get(COURSES).with(jwtWithRoles("LEARNER")).param(name, value))
                .andExpect(status().isBadRequest());
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"page, -1", "size, 0", "size, 101"})
    void rejectsInvalidManagementPagination(String name, String value) throws Exception {
        mockMvc.perform(get(COURSES + "/manage").with(trainer()).param(name, value))
                .andExpect(status().isBadRequest());
    }

    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.jdbc.core.JdbcTemplate jdbc;

    @Test
    void supportsAdminManagementAndCategoryFiltering() throws Exception {
        UUID category = UUID.randomUUID();
        jdbc.update("INSERT INTO categories (id, name) VALUES (?, ?)", category, category.toString());
        RequestPostProcessor owner = trainer();
        RequestPostProcessor admin = caller("ADMIN", UUID.randomUUID().toString());
        RequestPostProcessor learner = jwtWithRoles("LEARNER");
        String body = """
                {"title":"100%%_! guide","description":"Course material","level":"beginner","categoryId":"%s"}
                """.formatted(category);
        String location = mockMvc.perform(post(COURSES).with(owner)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getHeader("Location");

        mockMvc.perform(get(location).with(owner)).andExpect(status().isOk());
        mockMvc.perform(get(location).with(admin)).andExpect(status().isOk());
        mockMvc.perform(get(COURSES + "/manage").with(admin)).andExpect(status().isOk());
        mockMvc.perform(patch(location + "/publish").with(admin)).andExpect(status().isOk());
        mockMvc.perform(get(location).with(learner)).andExpect(status().isOk());
        mockMvc.perform(get(COURSES).with(learner).param("categoryId", category.toString())
                        .param("q", "%_!").param("sort", "id,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
        mockMvc.perform(get(COURSES).with(learner).param("categoryId", category.toString())
                        .param("q", " ").param("level", " "))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
        mockMvc.perform(post(COURSES).with(owner).contentType(MediaType.APPLICATION_JSON)
                        .content(body.replace(category.toString(), UUID.randomUUID().toString())))
                .andExpect(status().isBadRequest());
        mockMvc.perform(patch(COURSES + "/" + UUID.randomUUID() + "/publish").with(owner))
                .andExpect(status().isNotFound());
    }

    @Test
    void rejectsUnsupportedLevelsOnCreateUpdateAndSearch() throws Exception {
        RequestPostProcessor owner = trainer();
        String valid = """
                {"title":"Course levels","description":"Material","level":" Intermediate "}
                """;
        String invalid = valid.replace(" Intermediate ", "TEST");
        mockMvc.perform(post(COURSES).with(owner).contentType(MediaType.APPLICATION_JSON).content(invalid))
                .andExpect(status().isBadRequest());
        String location = mockMvc.perform(post(COURSES).with(owner)
                        .contentType(MediaType.APPLICATION_JSON).content(valid))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.level").value("INTERMEDIATE"))
                .andReturn().getResponse().getHeader("Location");
        mockMvc.perform(put(location).with(owner).contentType(MediaType.APPLICATION_JSON).content(invalid))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(COURSES).with(jwtWithRoles("LEARNER")).param("level", "TEST"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void rejectsMissingOrMalformedTrainerSubject() throws Exception {
        mockMvc.perform(get(COURSES + "/manage").with(caller("TRAINER", "malformed")))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get(COURSES + "/manage").with(caller("TRAINER", null)))
                .andExpect(status().isUnauthorized());
    }

    private static RequestPostProcessor caller(String role, String subject) {
        return jwt().jwt(token -> token.claims(claims -> {
                    claims.remove("sub");
                    if (subject != null) {
                        claims.put("sub", subject);
                    }
                    claims.put(SecurityConfig.ROLES_CLAIM, List.of(role));
                }))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }
}
