package com.syskan.lms.notification.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import jakarta.servlet.FilterChain;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** Unit test with Mockito: no Spring context, runs in milliseconds. */
class RequestIdFilterTest {

    private final RequestIdFilter filter = new RequestIdFilter();
    private final FilterChain chain = mock(FilterChain.class);
    private final MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/anything");
    private final MockHttpServletResponse response = new MockHttpServletResponse();
    private final AtomicReference<String> requestIdSeenByChain = new AtomicReference<>();

    @BeforeEach
    void captureMdcInsideChain() throws Exception {
        doAnswer(invocation -> {
            requestIdSeenByChain.set(MDC.get(RequestIdFilter.MDC_KEY));
            return null;
        }).when(chain).doFilter(any(), any());
    }

    @Test
    void validHeaderIsEchoedAndPutInMdc() throws Exception {
        request.addHeader(RequestIdFilter.HEADER, "abc-123-XYZ");

        filter.doFilter(request, response, chain);

        assertThat(response.getHeader(RequestIdFilter.HEADER)).isEqualTo("abc-123-XYZ");
        assertThat(requestIdSeenByChain.get()).isEqualTo("abc-123-XYZ");
        verify(chain).doFilter(request, response);
    }

    @Test
    void headerOfExactly64CharactersIsAccepted() throws Exception {
        String id = "a".repeat(64);
        request.addHeader(RequestIdFilter.HEADER, id);

        filter.doFilter(request, response, chain);

        assertThat(response.getHeader(RequestIdFilter.HEADER)).isEqualTo(id);
    }

    @Test
    void missingHeaderGetsAUuid() throws Exception {
        filter.doFilter(request, response, chain);

        assertIsGeneratedUuid(response.getHeader(RequestIdFilter.HEADER));
        assertThat(requestIdSeenByChain.get()).isEqualTo(response.getHeader(RequestIdFilter.HEADER));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"has space", "semi;colon", "under_score", "<script>"})
    void invalidHeaderIsReplacedByAUuid(String invalid) throws Exception {
        if (invalid != null) {
            request.addHeader(RequestIdFilter.HEADER, invalid);
        }

        filter.doFilter(request, response, chain);

        assertIsGeneratedUuid(response.getHeader(RequestIdFilter.HEADER));
    }

    @Test
    void headerLongerThan64CharactersIsReplaced() throws Exception {
        request.addHeader(RequestIdFilter.HEADER, "a".repeat(65));

        filter.doFilter(request, response, chain);

        assertIsGeneratedUuid(response.getHeader(RequestIdFilter.HEADER));
    }

    @Test
    void mdcIsClearedAfterTheRequestEvenWhenTheChainThrows() throws Exception {
        doAnswer(invocation -> {
            throw new IllegalStateException("boom");
        }).when(chain).doFilter(any(), any());

        try {
            filter.doFilter(request, response, chain);
        } catch (IllegalStateException expected) {
            // the filter must not swallow errors
        }

        assertThat(MDC.get(RequestIdFilter.MDC_KEY)).isNull();
    }

    @Test
    void mdcIsClearedAfterANormalRequest() throws Exception {
        filter.doFilter(request, response, chain);

        assertThat(MDC.get(RequestIdFilter.MDC_KEY)).isNull();
    }

    private static void assertIsGeneratedUuid(String value) {
        assertThat(value).isNotNull();
        assertThat(UUID.fromString(value).toString()).isEqualTo(value);
    }
}
