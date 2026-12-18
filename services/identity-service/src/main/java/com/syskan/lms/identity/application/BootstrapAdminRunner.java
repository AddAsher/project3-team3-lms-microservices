package com.syskan.lms.identity.application;

import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Runs {@link BootstrapAdminService#ensureAdmin} once at startup, after Flyway and before the service reports
 * ready. In the {@code prod} profile an admin is required: with no admin and no secrets the startup fails.
 * The secrets arrive as files in {@code /run/secrets/} (Spring's config tree, compose.prod-like.yml).
 */
@Component
public class BootstrapAdminRunner implements ApplicationRunner {

    private final BootstrapAdminService service;
    private final String email;
    private final String password;
    private final boolean required;

    @Autowired
    public BootstrapAdminRunner(BootstrapAdminService service,
            @Value("${lms.bootstrap-admin.email:}") String email,
            @Value("${lms.bootstrap-admin.password:}") String password, Environment environment) {
        this(service, email, password, Set.of(environment.getActiveProfiles()));
    }

    BootstrapAdminRunner(BootstrapAdminService service, String email, String password, Set<String> profiles) {
        this.service = service;
        this.email = email;
        this.password = password;
        this.required = profiles.contains("prod");
    }

    @Override
    public void run(ApplicationArguments args) {
        service.ensureAdmin(email, password, required);
    }
}
