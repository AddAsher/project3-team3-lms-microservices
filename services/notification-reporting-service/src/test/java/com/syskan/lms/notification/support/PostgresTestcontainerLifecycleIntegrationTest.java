package com.syskan.lms.notification.support;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.ClassOrderer;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestClassOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.TestPropertySource;

/**
 * The shared Postgres container lives for the whole test JVM, whatever happens to Spring contexts.
 *
 * <ol>
 *   <li>a class on the usual shared context (cached for every integration test after it);</li>
 *   <li>a class with its own context that is closed afterwards ({@code @DirtiesContext});</li>
 *   <li>a class on the shared context again: it must still reach the same running container.</li>
 * </ol>
 *
 * Before M5 step 3 failed: the container was a bean, and Spring Boot's Testcontainers support closes a
 * container bean when its context closes, even with {@code destroyMethod = ""}. The cached shared
 * context was left pointing at a stopped database, so every later test class failed.
 */
@TestClassOrder(ClassOrderer.OrderAnnotation.class)
class PostgresTestcontainerLifecycleIntegrationTest {

    static String containerId;

    @Nested
    @Order(1)
    class OnTheSharedContext extends AbstractIntegrationTest {

        @Autowired
        private JdbcTemplate jdbc;

        @Test
        void usesTheDatabase() {
            containerId = PostgresTestcontainer.POSTGRES.getContainerId();
            assertThat(jdbc.queryForObject("select 1", Integer.class)).isEqualTo(1);
        }
    }

    @Nested
    @Order(2)
    @DirtiesContext
    @TestPropertySource(properties = "lms.test.own-context=true")
    class OnItsOwnContextWhichIsClosedAfterwards extends AbstractIntegrationTest {

        @Autowired
        private JdbcTemplate jdbc;

        @Test
        void usesTheDatabase() {
            assertThat(jdbc.queryForObject("select 1", Integer.class)).isEqualTo(1);
        }
    }

    @Nested
    @Order(3)
    class OnTheSharedContextAgain extends AbstractIntegrationTest {

        @Autowired
        private JdbcTemplate jdbc;

        @Test
        void stillReachesTheSameRunningContainer() {
            assertThat(PostgresTestcontainer.POSTGRES.isRunning()).isTrue();
            assertThat(PostgresTestcontainer.POSTGRES.getContainerId()).isEqualTo(containerId);
            assertThat(jdbc.queryForObject("select count(*) from flyway_schema_history", Integer.class))
                    .isPositive();
        }
    }
}
