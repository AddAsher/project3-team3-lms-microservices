package com.syskan.lms.gateway.security;

import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * The gateway's route-level RBAC rules ({@code lms.gateway.rbac.rules} in config-repo/api-gateway.yml and,
 * identical, in application.yml). An ordered list: the first rule whose method and path match decides.
 *
 * @param rules the rules, in order; none means every protected request only needs a valid token
 */
@ConfigurationProperties("lms.gateway.rbac")
public record RbacProperties(List<Rule> rules) {

    public RbacProperties {
        rules = rules == null ? List.of() : List.copyOf(rules);
    }

    /**
     * One rule.
     *
     * @param method an HTTP method, several separated by commas, or {@code *} for any
     * @param path   a Spring path pattern: {@code *} is one path segment, {@code **} any number
     * @param access {@code public}, {@code authenticated}, or roles separated by commas (any one is enough)
     */
    public record Rule(String method, String path, String access) {
    }
}
