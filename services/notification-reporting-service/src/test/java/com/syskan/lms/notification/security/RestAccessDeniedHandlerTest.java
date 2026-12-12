package com.syskan.lms.notification.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.syskan.lms.notification.common.ErrorResponseWriter;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import tools.jackson.databind.json.JsonMapper;

/** Unit test: URL-level access denials are written as a JSON ErrorResponse. */
class RestAccessDeniedHandlerTest {

    private final RestAccessDeniedHandler handler =
            new RestAccessDeniedHandler(new ErrorResponseWriter(JsonMapper.builder().build()));

    @Test
    void writes403ErrorResponse() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/admin/thing");
        MockHttpServletResponse response = new MockHttpServletResponse();

        handler.handle(request, response, new AccessDeniedException("internal detail"));

        assertThat(response.getStatus()).isEqualTo(403);
        assertThat(response.getContentType()).startsWith("application/json");
        assertThat(response.getContentAsString())
                .contains("\"code\":\"FORBIDDEN\"", "\"path\":\"/api/v1/admin/thing\"")
                .doesNotContain("internal detail");
    }
}
