package com.syskan.lms.review.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.syskan.lms.review.application.ReviewModeration;
import com.syskan.lms.review.application.ReviewModeration.ModerationStatus;
import com.syskan.lms.review.common.ForbiddenException;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class ReviewModerationControllerTest {
    @Test
    void passesAuthenticatedAdministratorNotAClientSuppliedActor() {
        ReviewModeration service = mock(ReviewModeration.class);
        ReviewModerationController controller = new ReviewModerationController(service);
        UUID admin = UUID.randomUUID();
        UUID review = UUID.randomUUID();
        var expected = new ReviewModeration.ReviewView(review, UUID.randomUUID(), 5, "Helpful",
                ModerationStatus.HIDDEN, Instant.now());
        when(service.moderate(review, admin, ModerationStatus.HIDDEN)).thenReturn(expected);
        Jwt jwt = Jwt.withTokenValue("test").header("alg", "none").subject(admin.toString()).build();

        assertThat(controller.moderate(review, jwt,
                new ReviewModerationController.ModerationRequest(ModerationStatus.HIDDEN))).isEqualTo(expected);
        verify(service).moderate(review, admin, ModerationStatus.HIDDEN);
    }

    @Test
    void rejectsMalformedAdministratorIdentity() {
        ReviewModerationController controller = new ReviewModerationController(mock(ReviewModeration.class));
        Jwt jwt = Jwt.withTokenValue("test").header("alg", "none").subject("not-a-uuid").build();
        var request = new ReviewModerationController.ModerationRequest(ModerationStatus.VISIBLE);
        UUID review = UUID.randomUUID();

        assertThatThrownBy(() -> controller.moderate(review, jwt, request))
                .isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> controller.moderate(review, null, request))
                .isInstanceOf(ForbiddenException.class);
    }
}
