package com.syskan.lms.course;

import com.syskan.lms.course.support.PostgresTestcontainer;
import org.springframework.boot.SpringApplication;

/**
 * Runs the service locally against a throwaway Testcontainers Postgres:
 * {@code .\mvnw.cmd spring-boot:test-run}. No local database or LMS_DB_PASSWORD needed.
 */
public class TestCourseServiceApplication {

    public static void main(String[] args) {
        SpringApplication.from(CourseServiceApplication::main).with(PostgresTestcontainer.class).run(args);
    }
}
