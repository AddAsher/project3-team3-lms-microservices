package com.syskan.lms.content;

import com.syskan.lms.content.support.PostgresTestcontainer;
import org.springframework.boot.SpringApplication;

/**
 * Runs the service locally against a throwaway Testcontainers Postgres:
 * {@code .\mvnw.cmd spring-boot:test-run}. No local database or LMS_DB_PASSWORD needed.
 */
public class TestContentServiceApplication {

    public static void main(String[] args) {
        SpringApplication.from(ContentServiceApplication::main).with(PostgresTestcontainer.class).run(args);
    }
}
