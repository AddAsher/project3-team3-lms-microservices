package com.syskan.lms.content.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RequestIdFilterTest {

    final RequestIdFilter filter = new RequestIdFilter();

    String run(String incoming, AtomicReference<String> seenInMdc) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/x");
        if (incoming != null) {
            request.addHeader(RequestIdFilter.HEADER, incoming);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> seenInMdc.set(MDC.get(RequestIdFilter.MDC_KEY)));
        return response.getHeader(RequestIdFilter.HEADER);
    }

    @Test
    void validHeaderIsEchoedAndPutInMdc() throws Exception {
        AtomicReference<String> mdc = new AtomicReference<>();
        assertThat(run("abc-123", mdc)).isEqualTo("abc-123");
        assertThat(mdc.get()).isEqualTo("abc-123");
        assertThat(MDC.get(RequestIdFilter.MDC_KEY)).isNull();
    }

    @Test
    void missingHeaderGetsUuid() throws Exception {
        String id = run(null, new AtomicReference<>());
        assertThat(UUID.fromString(id)).isNotNull();
    }

    @Test
    void unsafeOrTooLongHeaderIsReplaced() throws Exception {
        assertThat(run("bad id;drop", new AtomicReference<>())).isNotEqualTo("bad id;drop");
        String tooLong = "a".repeat(65);
        assertThat(run(tooLong, new AtomicReference<>())).isNotEqualTo(tooLong);
    }
}
