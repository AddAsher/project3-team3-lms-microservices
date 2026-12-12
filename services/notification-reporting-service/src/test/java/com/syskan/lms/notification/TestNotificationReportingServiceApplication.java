package com.syskan.lms.notification;

import com.syskan.lms.notification.support.PostgresTestcontainer;
import org.springframework.boot.SpringApplication;

/**
 * Runs the service locally against a throwaway Testcontainers Postgres:
 * {@code .\mvnw.cmd spring-boot:test-run}. No local database or LMS_DB_PASSWORD needed.
 */
public class TestNotificationReportingServiceApplication {

    public static void main(String[] args) {
        SpringApplication.from(NotificationReportingServiceApplication::main).with(PostgresTestcontainer.class).run(args);
    }
}
