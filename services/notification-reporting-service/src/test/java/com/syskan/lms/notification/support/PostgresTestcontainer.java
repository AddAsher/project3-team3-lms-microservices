package com.syskan.lms.notification.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * One real Postgres for the whole test run (no H2). The container is static and started once,
 * so every Spring test context reuses it; Testcontainers removes it when the JVM exits.
 * {@code @ServiceConnection} points the datasource (and Flyway) at it automatically.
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

    @Bean(destroyMethod = "")
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return POSTGRES;
    }
}
