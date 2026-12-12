package com.syskan.lms.identity;

import com.syskan.lms.identity.support.PostgresTestcontainer;
import org.springframework.boot.SpringApplication;

/**
 * Runs the service locally against a throwaway Testcontainers Postgres:
 * {@code .\mvnw.cmd spring-boot:test-run}. No local database or LMS_DB_PASSWORD needed.
 */
public class TestIdentityServiceApplication {

    public static void main(String[] args) {
        SpringApplication.from(IdentityServiceApplication::main).with(PostgresTestcontainer.class).run(args);
    }
}
