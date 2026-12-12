package com.syskan.lms.notification.api;

import java.util.List;

import com.syskan.lms.notification.api.dto.ServiceInfoResponse;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Small authenticated endpoint that shows the service is up and wired. Keep it or delete it. */
@RestController
@RequestMapping("/api/v1/notification")
public class ServiceInfoController {

    private final String service;
    private final String version;
    private final Environment environment;

    public ServiceInfoController(@Value("${spring.application.name}") String service,
            @Value("${info.app.version:unknown}") String version, Environment environment) {
        this.service = service;
        this.version = version;
        this.environment = environment;
    }

    @Operation(summary = "Service name, version and active profiles (requires a token)")
    @GetMapping("/info")
    public ServiceInfoResponse info() {
        return new ServiceInfoResponse(service, version, List.of(environment.getActiveProfiles()));
    }
}
