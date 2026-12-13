package com.syskan.lms.config;

import java.io.IOException;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.boot.actuate.endpoint.web.PathMappedEndpoints;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Under {@code /actuator} only the exposed endpoints answer (health and prometheus, P3-SEC-001, ASSUMPTIONS
 * D-20); every other {@code /actuator/...} path is 404. Without this, a path such as {@code /actuator/info}
 * falls through to the config server's own {@code GET /{application}/{profile}} and returns the shared
 * config for an application called "actuator" (200), which looks like an exposed actuator endpoint.
 * The exposed paths are read from the actuator itself, so changing the exposure needs no change here.
 */
@Component
class UnexposedActuatorPathFilter extends OncePerRequestFilter {

    private final PathMappedEndpoints endpoints;

    UnexposedActuatorPathFilter(PathMappedEndpoints endpoints) {
        this.endpoints = endpoints;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        String base = endpoints.getBasePath();
        if (path.equals(base) || !path.startsWith(base + "/")) {
            return true;
        }
        return endpoints.getAllPaths().stream()
                .anyMatch(exposed -> path.equals(exposed) || path.startsWith(exposed + "/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException {
        response.sendError(HttpStatus.NOT_FOUND.value());
    }
}
