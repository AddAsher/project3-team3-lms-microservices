package com.syskan.lms.identity.application;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Set;

import com.syskan.lms.identity.application.BootstrapAdminService.Outcome;
import org.junit.jupiter.api.Test;

/** The startup hook: the prod profile makes the bootstrap admin required, every other profile doesn't. */
class BootstrapAdminRunnerTest {

    private final BootstrapAdminService service = mock(BootstrapAdminService.class);

    @Test
    void prodRequiresAnAdmin() {
        when(service.ensureAdmin("a@x.test", "pw", true)).thenReturn(Outcome.CREATED);

        new BootstrapAdminRunner(service, "a@x.test", "pw", Set.of("prod")).run(null);

        verify(service).ensureAdmin("a@x.test", "pw", true);
    }

    @Test
    void otherProfilesDoNotRequireOne() {
        when(service.ensureAdmin(null, null, false)).thenReturn(Outcome.NOT_CONFIGURED);

        new BootstrapAdminRunner(service, null, null, Set.of("stage")).run(null);
        new BootstrapAdminRunner(service, null, null, Set.of()).run(null);

        verify(service, org.mockito.Mockito.times(2)).ensureAdmin(null, null, false);
    }

    @Test
    void aFailureStopsTheStartup() {
        when(service.ensureAdmin(null, null, true)).thenThrow(new IllegalStateException("no admin"));

        assertThatThrownBy(() -> new BootstrapAdminRunner(service, null, null, Set.of("prod")).run(null))
                .isInstanceOf(IllegalStateException.class);
    }
}
