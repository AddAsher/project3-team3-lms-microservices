package com.syskan.lms.gateway.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpMethod;

/** Rule parsing, first-match order and the default for unmatched requests. */
class AccessPolicyTest {

    private static RbacProperties.Rule rule(String method, String path, String access) {
        return new RbacProperties.Rule(method, path, access);
    }

    private final AccessPolicy policy = AccessPolicy.of(List.of(
            rule("POST", "/api/v1/auth/login", "public"),
            rule("GET", "/api/v1/courses/manage", "TRAINER, ADMIN"),
            rule("GET,PATCH", "/api/v1/courses/*", "Authenticated"),
            rule("*", "/api/v1/admin/**", "ADMIN")));

    @Test
    void firstMatchingRuleWins() {
        assertThat(policy.requirementFor(HttpMethod.GET, "/api/v1/courses/manage").roles())
                .containsExactly("TRAINER", "ADMIN");
        assertThat(policy.ruleIndexFor(HttpMethod.GET, "/api/v1/courses/manage")).isEqualTo(1);
        assertThat(policy.requirementFor(HttpMethod.GET, "/api/v1/courses/42"))
                .isEqualTo(AccessPolicy.Requirement.AUTHENTICATED);
    }

    @Test
    void methodListAndAnyMethod() {
        assertThat(policy.ruleIndexFor(HttpMethod.PATCH, "/api/v1/courses/42")).isEqualTo(2);
        assertThat(policy.ruleIndexFor(HttpMethod.DELETE, "/api/v1/admin/users/1")).isEqualTo(3);
        assertThat(policy.ruleIndexFor(HttpMethod.DELETE, "/api/v1/courses/42")).isEqualTo(-1);
    }

    @Test
    void unmatchedRequestNeedsAValidToken() {
        assertThat(policy.requirementFor(HttpMethod.GET, "/somewhere/else"))
                .isEqualTo(AccessPolicy.Requirement.AUTHENTICATED);
        assertThat(policy.requirementFor(HttpMethod.GET, "/api/v1/auth/login"))
                .as("method must match too").isEqualTo(AccessPolicy.Requirement.AUTHENTICATED);
        assertThat(policy.requirementFor(HttpMethod.POST, "/api/v1/auth/login"))
                .isEqualTo(AccessPolicy.Requirement.PUBLIC);
    }

    @Test
    void roleRequirementNeedsOneOfTheRoles() {
        AccessPolicy.Requirement adminOrTrainer = policy.requirementFor(HttpMethod.GET, "/api/v1/courses/manage");

        assertThat(adminOrTrainer.allows(Set.of("LEARNER", "TRAINER"))).isTrue();
        assertThat(adminOrTrainer.allows(Set.of("LEARNER"))).isFalse();
        assertThat(adminOrTrainer.allows(Set.of())).isFalse();
        assertThat(AccessPolicy.Requirement.AUTHENTICATED.allows(Set.of())).isTrue();
        assertThat(adminOrTrainer).hasToString("TRAINER,ADMIN");
        assertThat(AccessPolicy.Requirement.PUBLIC).hasToString("public");
    }

    @Test
    void noRulesMeansEverythingNeedsAToken() {
        AccessPolicy empty = AccessPolicy.of(new RbacProperties(null).rules());

        assertThat(empty.size()).isZero();
        assertThat(empty.requirementFor(HttpMethod.POST, "/api/v1/auth/login"))
                .isEqualTo(AccessPolicy.Requirement.AUTHENTICATED);
    }

    @ParameterizedTest(name = "{0} {1} {2} -> {3}")
    @CsvSource(delimiter = '|', quoteCharacter = '"', nullValues = "null", value = {
        "null  | /a       | public    | method is missing",
        "\" \"   | /a       | public    | method is missing",
        "FETCH | /a       | public    | unknown HTTP method 'FETCH'",
        "GET   | null     | public    | path must start with /",
        "GET   | a/b      | public    | path must start with /",
        "GET   | /a       | null      | access is missing",
        "GET   | /a       | \" \"       | access is missing",
        "GET   | /a       | admin     | 'admin' is not public, authenticated or a role name",
        "GET   | /a       | ADMIN,,X  | '' is not public, authenticated or a role name",
    })
    void unclearRuleStopsStartupAndNamesTheRule(String method, String path, String access, String problem) {
        List<RbacProperties.Rule> rules = List.of(rule("GET", "/ok", "public"), rule(method, path, access));

        assertThatIllegalArgumentException().isThrownBy(() -> AccessPolicy.of(rules))
                .withMessageStartingWith("lms.gateway.rbac.rules[1] ")
                .withMessageContaining(problem);
    }
}
