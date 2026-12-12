package com.syskan.lms.identity.api;

import com.syskan.lms.identity.api.dto.ChangePasswordRequest;
import com.syskan.lms.identity.api.dto.UpdateProfileRequest;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.application.UserService;
import com.syskan.lms.identity.common.ErrorResponse;
import com.syskan.lms.identity.security.CurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The caller's own account. Any signed-in role. */
@RestController
@RequestMapping("/api/v1/users/me")
@Tag(name = "My account", description = "Read and edit your own account (any role)")
@PreAuthorize("hasAnyRole('LEARNER','TRAINER','ADMIN')")
public class UserController {

    private final UserService users;

    public UserController(UserService users) {
        this.users = users;
    }

    @GetMapping
    @Operation(summary = "Your account", description = "Roles: LEARNER, TRAINER, ADMIN.")
    @ApiResponse(responseCode = "200", description = "The user",
            content = @Content(schema = @Schema(implementation = UserResponse.class),
                    examples = @ExampleObject(value = ApiExamples.USER)))
    @ApiResponse(responseCode = "401", description = "UNAUTHORIZED: no token, or an invalid or expired one",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.UNAUTHORIZED)))
    @ApiResponse(responseCode = "403", description = "FORBIDDEN: the token has no LMS role",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.FORBIDDEN)))
    @ApiResponse(responseCode = "404", description = "NOT_FOUND: the token's user no longer exists",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.NOT_FOUND)))
    public UserResponse me(@AuthenticationPrincipal Jwt jwt) {
        return users.me(CurrentUser.id(jwt));
    }

    @PatchMapping
    @Operation(summary = "Change your first and last name",
            description = "Roles: LEARNER, TRAINER, ADMIN. The email can't be changed.")
    @ApiResponse(responseCode = "200", description = "The updated user",
            content = @Content(schema = @Schema(implementation = UserResponse.class),
                    examples = @ExampleObject(value = ApiExamples.USER)))
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.VALIDATION_FAILED)))
    @ApiResponse(responseCode = "401", description = "UNAUTHORIZED",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.UNAUTHORIZED)))
    @ApiResponse(responseCode = "403", description = "FORBIDDEN",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.FORBIDDEN)))
    @ApiResponse(responseCode = "404", description = "NOT_FOUND",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.NOT_FOUND)))
    public UserResponse updateProfile(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody UpdateProfileRequest request) {
        return users.updateProfile(CurrentUser.id(jwt), request);
    }

    @PutMapping("/password")
    @Operation(summary = "Change your password",
            description = "Roles: LEARNER, TRAINER, ADMIN. Signs out your other sessions (their refresh tokens are "
                    + "revoked); this session keeps working.")
    @ApiResponse(responseCode = "204", description = "Changed")
    @ApiResponse(responseCode = "400", description = "INVALID_CURRENT_PASSWORD, or VALIDATION_FAILED (weak new "
            + "password, or the same as the current one)",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class), examples = {
                    @ExampleObject(name = "INVALID_CURRENT_PASSWORD", value = ApiExamples.INVALID_CURRENT_PASSWORD),
                    @ExampleObject(name = "VALIDATION_FAILED", value = ApiExamples.VALIDATION_FAILED)}))
    @ApiResponse(responseCode = "401", description = "UNAUTHORIZED",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.UNAUTHORIZED)))
    @ApiResponse(responseCode = "403", description = "FORBIDDEN",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.FORBIDDEN)))
    @ApiResponse(responseCode = "404", description = "NOT_FOUND",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.NOT_FOUND)))
    public ResponseEntity<Void> changePassword(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody ChangePasswordRequest request) {
        users.changePassword(CurrentUser.id(jwt), CurrentUser.sessionId(jwt), request);
        return ResponseEntity.noContent().build();
    }
}
