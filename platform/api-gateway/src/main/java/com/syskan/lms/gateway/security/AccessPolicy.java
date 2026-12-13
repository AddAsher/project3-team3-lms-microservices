package com.syskan.lms.gateway.security;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.http.HttpMethod;
import org.springframework.http.server.PathContainer;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * Decides what a request needs at the gateway: nothing ({@code public}), a valid token
 * ({@code authenticated}), or a valid token with one of some roles. Built from {@link RbacProperties}.
 * <ul>
 * <li>The rules are tried in order; the <b>first</b> whose method and path match decides.</li>
 * <li>A request no rule matches needs a valid token (default-deny for anonymous callers).</li>
 * <li>Checks are coarse, by role only. Owner and enrolment checks stay in the services.</li>
 * </ul>
 * A rule that can't be understood stops the gateway at startup, naming the rule.
 */
public final class AccessPolicy {

    private static final Set<String> HTTP_METHODS = Set.of("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS");
    private static final Pattern ROLE = Pattern.compile("[A-Z][A-Z_]*");

    private final List<CompiledRule> rules;

    private AccessPolicy(List<CompiledRule> rules) {
        this.rules = rules;
    }

    public static AccessPolicy of(List<RbacProperties.Rule> definitions) {
        List<CompiledRule> compiled = new ArrayList<>();
        for (int i = 0; i < definitions.size(); i++) {
            RbacProperties.Rule rule = definitions.get(i);
            try {
                compiled.add(new CompiledRule(methods(rule.method()), pattern(rule.path()), requirement(rule.access())));
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException("lms.gateway.rbac.rules[" + i + "] " + rule + ": " + e.getMessage(), e);
            }
        }
        return new AccessPolicy(List.copyOf(compiled));
    }

    /** What the first matching rule requires, or {@link Requirement#AUTHENTICATED} if none matches. */
    public Requirement requirementFor(HttpMethod method, String path) {
        int index = ruleIndexFor(method, path);
        return index < 0 ? Requirement.AUTHENTICATED : rules.get(index).requirement();
    }

    /** Position of the rule that decides this request (0-based, as in the config list), or -1 if none. */
    public int ruleIndexFor(HttpMethod method, String path) {
        PathContainer container = PathContainer.parsePath(path);
        for (int i = 0; i < rules.size(); i++) {
            if (rules.get(i).matches(method, container)) {
                return i;
            }
        }
        return -1;
    }

    /** Number of rules. */
    public int size() {
        return rules.size();
    }

    private static Set<HttpMethod> methods(String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("method is missing (use * for any)");
        }
        if (value.trim().equals("*")) {
            return Set.of();
        }
        Set<HttpMethod> methods = new LinkedHashSet<>();
        for (String name : value.split(",")) {
            String upper = name.trim().toUpperCase(Locale.ROOT);
            if (!HTTP_METHODS.contains(upper)) {
                throw new IllegalArgumentException("unknown HTTP method '" + name.trim() + "'");
            }
            methods.add(HttpMethod.valueOf(upper));
        }
        return Collections.unmodifiableSet(methods);
    }

    private static PathPattern pattern(String path) {
        if (path == null || !path.startsWith("/")) {
            throw new IllegalArgumentException("path must start with /");
        }
        return PathPatternParser.defaultInstance.parse(path);
    }

    private static Requirement requirement(String access) {
        if (access == null || access.isBlank()) {
            throw new IllegalArgumentException("access is missing (public, authenticated or roles)");
        }
        String trimmed = access.trim();
        if (trimmed.equalsIgnoreCase("public")) {
            return Requirement.PUBLIC;
        }
        if (trimmed.equalsIgnoreCase("authenticated")) {
            return Requirement.AUTHENTICATED;
        }
        Set<String> roles = new LinkedHashSet<>();
        for (String role : trimmed.split(",")) {
            String name = role.trim();
            if (!ROLE.matcher(name).matches()) {
                throw new IllegalArgumentException("'" + name + "' is not public, authenticated or a role name"
                        + " in capitals (e.g. ADMIN)");
            }
            roles.add(name);
        }
        return new Requirement(Kind.ROLES, Collections.unmodifiableSet(roles));
    }

    /** The three kinds of rule. */
    public enum Kind {
        PUBLIC, AUTHENTICATED, ROLES
    }

    /**
     * What a request needs.
     *
     * @param kind  public, authenticated or roles
     * @param roles for {@link Kind#ROLES}: the caller needs at least one of these; empty otherwise
     */
    public record Requirement(Kind kind, Set<String> roles) {

        public static final Requirement PUBLIC = new Requirement(Kind.PUBLIC, Set.of());
        public static final Requirement AUTHENTICATED = new Requirement(Kind.AUTHENTICATED, Set.of());

        /** True if an authenticated caller with these roles meets the requirement. */
        public boolean allows(Collection<String> callerRoles) {
            return kind != Kind.ROLES || callerRoles.stream().anyMatch(roles::contains);
        }

        @Override
        public String toString() {
            return kind == Kind.ROLES ? String.join(",", roles) : kind.name().toLowerCase(Locale.ROOT);
        }
    }

    private record CompiledRule(Set<HttpMethod> methods, PathPattern pattern, Requirement requirement) {

        boolean matches(HttpMethod method, PathContainer path) {
            return (methods.isEmpty() || methods.contains(method)) && pattern.matches(path);
        }
    }
}
