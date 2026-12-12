package com.syskan.lms.review;

import com.syskan.lms.review.support.PostgresTestcontainer;
import org.springframework.boot.SpringApplication;

/**
 * Runs the service locally against a throwaway Testcontainers Postgres:
 * {@code .\mvnw.cmd spring-boot:test-run}. No local database or LMS_DB_PASSWORD needed.
 */
public class TestReviewServiceApplication {

    public static void main(String[] args) {
        SpringApplication.from(ReviewServiceApplication::main).with(PostgresTestcontainer.class).run(args);
    }
}
