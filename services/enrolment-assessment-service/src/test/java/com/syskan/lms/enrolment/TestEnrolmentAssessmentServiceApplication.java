package com.syskan.lms.enrolment;

import com.syskan.lms.enrolment.support.PostgresTestcontainer;
import org.springframework.boot.SpringApplication;

/**
 * Runs the service locally against a throwaway Testcontainers Postgres:
 * {@code .\mvnw.cmd spring-boot:test-run}. No local database or LMS_DB_PASSWORD needed.
 */
public class TestEnrolmentAssessmentServiceApplication {

    public static void main(String[] args) {
        SpringApplication.from(EnrolmentAssessmentServiceApplication::main).with(PostgresTestcontainer.class).run(args);
    }
}
