package com.syskan.lms.identity.support;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.json.JsonMapper;

/**
 * identity-service integration tests: the template base class plus helpers to register and log in
 * through the real endpoints and read rows with JDBC. Same Spring context as every other integration test.
 * Tests that change accounts use fresh users from {@link #newEmail()}, never the seed users.
 */
public abstract class IdentityIntegrationTest extends AbstractIntegrationTest {

    public static final String PASSWORD = "Password123!";
    public static final UUID ADMIN1 = seedId(1);
    public static final UUID TRAINER1 = seedId(3);
    public static final UUID LEARNER1 = seedId(8);
    public static final UUID INACTIVE1 = seedId(26);

    @Autowired
    protected JdbcTemplate jdbc;

    @Autowired
    protected JsonMapper json;

    public static UUID seedId(int n) {
        return UUID.fromString(String.format("00000000-0000-4000-8000-%012d", n));
    }

    protected static String newEmail() {
        return "it-" + UUID.randomUUID() + "@example.test";
    }

    protected String body(Object value) {
        return json.writeValueAsString(value);
    }

    protected ResultActions postJson(String path, Object body) throws Exception {
        return mockMvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body(body)));
    }

    /** Registers a fresh LEARNER through the API and returns its id. */
    protected UUID register(String email) throws Exception {
        String response = postJson("/api/v1/auth/register",
                Map.of("firstName", "Test", "lastName", "User", "email", email, "password", PASSWORD))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(json.readTree(response).get("id").asString());
    }

    /** Logs in and returns the response body (accessToken, refreshToken, user...). */
    protected Map<String, Object> login(String email, String password) throws Exception {
        String response = postJson("/api/v1/auth/login", Map.of("email", email, "password", password))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return readMap(response);
    }

    @SuppressWarnings("unchecked")
    protected Map<String, Object> readMap(String content) {
        return json.readValue(content, Map.class);
    }

    protected int count(String sql, Object... args) {
        Integer n = jdbc.queryForObject(sql, Integer.class, args);
        return n == null ? 0 : n;
    }
}
