package com.syskan.lms.notification.api;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import java.util.concurrent.Callable;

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

    static final String UNKNOWN_INSTANCE = "unknown";

    private final String service;
    private final String version;
    private final String instance;
    private final Environment environment;

    public ServiceInfoController(@Value("${spring.application.name}") String service,
            @Value("${info.app.version:unknown}") String version, Environment environment) {
        this.service = service;
        this.version = version;
        this.environment = environment;
        this.instance = instanceName(environment.getProperty("HOSTNAME"), ServiceInfoController::localHostName);
    }

    @Operation(summary = "Service name, version, instance (which replica answered) and active profiles (requires a token)")
    @GetMapping("/info")
    public ServiceInfoResponse info() {
        return new ServiceInfoResponse(service, version, instance, List.of(environment.getActiveProfiles()));
    }

    /**
     * Which replica this is: the {@code HOSTNAME} variable (Docker sets it to the container id), else the
     * machine's host name, else {@value #UNKNOWN_INSTANCE}. The HA drill uses it to see who answered.
     */
    static String instanceName(String hostnameVariable, Callable<String> hostName) {
        if (hostnameVariable != null && !hostnameVariable.isBlank()) {
            return hostnameVariable;
        }
        try {
            return hostName.call();
        } catch (Exception e) {
            return UNKNOWN_INSTANCE;
        }
    }

    static String localHostName() throws UnknownHostException {
        return InetAddress.getLocalHost().getHostName();
    }
}
