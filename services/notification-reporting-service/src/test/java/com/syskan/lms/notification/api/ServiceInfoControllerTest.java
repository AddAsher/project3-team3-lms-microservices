package com.syskan.lms.notification.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.UnknownHostException;

import org.junit.jupiter.api.Test;

/** Which replica answered: HOSTNAME first, then the machine's host name, else "unknown". */
class ServiceInfoControllerTest {

    @Test
    void hostnameVariableWins() {
        assertThat(ServiceInfoController.instanceName("replica-2", () -> "other")).isEqualTo("replica-2");
    }

    @Test
    void missingOrBlankHostnameFallsBackToTheHostName() {
        assertThat(ServiceInfoController.instanceName(null, () -> "my-laptop")).isEqualTo("my-laptop");
        assertThat(ServiceInfoController.instanceName(" ", () -> "my-laptop")).isEqualTo("my-laptop");
    }

    @Test
    void anUnresolvableHostNameGivesUnknown() {
        assertThat(ServiceInfoController.instanceName(null, () -> {
            throw new UnknownHostException("no name");
        })).isEqualTo(ServiceInfoController.UNKNOWN_INSTANCE);
    }

    @Test
    void localHostNameIsNotBlank() throws Exception {
        assertThat(ServiceInfoController.localHostName()).isNotBlank();
    }
}
