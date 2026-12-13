package com.syskan.lms.notification.security;

import java.io.IOException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import com.syskan.lms.notification.common.ErrorResponseWriter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.stereotype.Component;

/**
 * A bearer token that was sent but not accepted.
 * <ul>
 * <li>The token is bad (signature, expiry, issuer, audience, format): 401 through the entry point, as before.</li>
 * <li>The token could not be checked at all, because the identity service's public keys (JWKS) could not be
 *     fetched, e.g. right after this service started while an identity replica is restarting:
 *     <b>503</b> {@code SERVICE_UNAVAILABLE} with {@code Retry-After: 1}, like the gateway's own rule (ASSUMPTIONS
 *     D-17). Spring Security would otherwise let the exception through, which ends as a 500. A 503 is retried by
 *     the gateway for GET and HEAD (D-18); {@code Connection: close} makes that retry open a new connection, which
 *     goes to another replica.</li>
 * </ul>
 */
@Component
public class RestAuthenticationFailureHandler implements AuthenticationFailureHandler {

    private static final Logger log = LoggerFactory.getLogger(RestAuthenticationFailureHandler.class);

    private final RestAuthenticationEntryPoint entryPoint;
    private final ErrorResponseWriter writer;

    public RestAuthenticationFailureHandler(RestAuthenticationEntryPoint entryPoint, ErrorResponseWriter writer) {
        this.entryPoint = entryPoint;
        this.writer = writer;
    }

    @Override
    public void onAuthenticationFailure(HttpServletRequest request, HttpServletResponse response,
            AuthenticationException exception) throws IOException {
        if (exception instanceof AuthenticationServiceException) {
            log.warn("Token not checked, the identity service's keys are unavailable: {}", exception.getMessage());
            response.setHeader(HttpHeaders.RETRY_AFTER, "1");
            response.setHeader(HttpHeaders.CONNECTION, "close");
            writer.write(request, response, HttpStatus.SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE",
                    "The token can't be checked right now. Try again.");
            return;
        }
        entryPoint.commence(request, response, exception);
    }
}
