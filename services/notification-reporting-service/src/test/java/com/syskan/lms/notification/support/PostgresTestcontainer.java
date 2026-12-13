package com.syskan.lms.notification.support;

import org.springframework.boot.jdbc.autoconfigure.JdbcConnectionDetails;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * One real Postgres for the whole test JVM (no H2). The container is a static singleton, started once;
 * Testcontainers removes it when the JVM exits. Every Spring test context reuses it.
 *
 * <p>The container is deliberately <b>not</b> a Spring bean. Spring Boot's Testcontainers support closes
 * every container bean when its context closes ({@code destroyMethod = ""} does not prevent it), so a test
 * class with {@code @DirtiesContext} or its own context used to stop the shared database under every other
 * cached context. Only its connection details are a bean: the datasource and Flyway use them, exactly as
 * {@code @ServiceConnection} would, and closing a context leaves the container running.
 * {@code PostgresTestcontainerLifecycleIntegrationTest} proves it.
 */
@TestConfiguration(proxyBeanMethods = false)
public class PostgresTestcontainer {

    /** Same major version as the dev compose stack (18: newest major the bundled Flyway is verified with). */
    public static final String IMAGE = "postgres:18-alpine";

    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(DockerImageName.parse(IMAGE))
            .withDatabaseName("notification_db")
            .withUsername("notification_user");

    static {
        POSTGRES.start();
    }

    @Bean
    JdbcConnectionDetails postgresConnectionDetails() {
        return new JdbcConnectionDetails() {
            @Override
            public String getJdbcUrl() {
                return POSTGRES.getJdbcUrl();
            }

            @Override
            public String getUsername() {
                return POSTGRES.getUsername();
            }

            @Override
            public String getPassword() {
                return POSTGRES.getPassword();
            }
        };
    }
}
