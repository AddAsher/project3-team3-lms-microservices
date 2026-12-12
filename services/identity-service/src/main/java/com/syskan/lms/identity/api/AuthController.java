package com.syskan.lms.identity.api;

import java.net.URI;

import com.syskan.lms.identity.api.dto.LoginRequest;
import com.syskan.lms.identity.api.dto.LoginResponse;
import com.syskan.lms.identity.api.dto.RefreshTokenRequest;
import com.syskan.lms.identity.api.dto.RegisterRequest;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.application.AuthService;
import com.syskan.lms.identity.application.AuthTokens;
import com.syskan.lms.identity.common.ErrorResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Public: sign up, log in, refresh and log out. No access token needed (lms.security.public-paths). */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "Auth", description = "Public: register, log in, refresh, log out (no token needed)")
@SecurityRequirements
public class AuthController {

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/register")
    @PreAuthorize("permitAll()")
    @Operation(summary = "Register a new account",
            description = "Roles: public. Always creates an ACTIVE LEARNER and returns it, with no tokens: log in next.")
    @ApiResponse(responseCode = "201", description = "Created. Location: /api/v1/admin/users/{id}",
            headers = @Header(name = "Location", description = "/api/v1/admin/users/{id}"),
            content = @Content(schema = @Schema(implementation = UserResponse.class),
                    examples = @ExampleObject(value = ApiExamples.USER)))
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED (fieldErrors per field)",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.VALIDATION_FAILED)))
    @ApiResponse(responseCode = "409", description = "EMAIL_EXISTS",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.EMAIL_EXISTS)))
    public ResponseEntity<UserResponse> register(@Valid @RequestBody RegisterRequest request) {
        UserResponse user = auth.register(request);
        return ResponseEntity.created(URI.create("/api/v1/admin/users/" + user.id())).body(user);
    }

    @PostMapping("/login")
    @PreAuthorize("permitAll()")
    @Operation(summary = "Log in: get an access token and a refresh token",
            description = "Roles: public. Put accessToken in Swagger's Authorize button (or send 'Authorization: "
                    + "Bearer <token>'). 5 wrong passwords in a row lock the account for 15 minutes. "
                    + "Demo: admin1@lms.test / Password123!")
    @ApiResponse(responseCode = "200", description = "Tokens (expiries in epoch ms) and the user",
            content = @Content(schema = @Schema(implementation = LoginResponse.class),
                    examples = @ExampleObject(value = ApiExamples.LOGIN_RESPONSE)))
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED: missing email or password, bad email format",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.VALIDATION_FAILED)))
    @ApiResponse(responseCode = "401", description = "INVALID_CREDENTIALS (the same for unknown email and wrong "
            + "password)", content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.INVALID_CREDENTIALS)))
    @ApiResponse(responseCode = "403", description = "ACCOUNT_INACTIVE (correct password, deactivated account)",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.ACCOUNT_INACTIVE)))
    @ApiResponse(responseCode = "423", description = "ACCOUNT_LOCKED. Retry-After: seconds until the lock ends",
            headers = @Header(name = "Retry-After", description = "Seconds until the account unlocks"),
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.ACCOUNT_LOCKED)))
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        return toResponse(auth.login(request));
    }

    @PostMapping("/refresh")
    @PreAuthorize("permitAll()")
    @Operation(summary = "Swap a refresh token for new tokens",
            description = "Roles: public (the refresh token is the credential). Single use: the old refresh token "
                    + "stops working. Reusing an old one signs out that whole login session.")
    @ApiResponse(responseCode = "200", description = "New tokens, with the user's current roles",
            content = @Content(schema = @Schema(implementation = LoginResponse.class),
                    examples = @ExampleObject(value = ApiExamples.LOGIN_RESPONSE)))
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED: refreshToken missing",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.VALIDATION_FAILED)))
    @ApiResponse(responseCode = "401", description = "INVALID_REFRESH_TOKEN: unknown, expired, revoked, reused, "
            + "or the account is inactive", content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.INVALID_REFRESH_TOKEN)))
    public LoginResponse refresh(@Valid @RequestBody RefreshTokenRequest request) {
        return toResponse(auth.refresh(request.refreshToken()));
    }

    @PostMapping("/logout")
    @PreAuthorize("permitAll()")
    @Operation(summary = "Log out: revoke a refresh token",
            description = "Roles: public. Always 204, also for an unknown or already revoked token. The access "
                    + "token keeps working until it expires (at most 15 minutes).")
    @ApiResponse(responseCode = "204", description = "Revoked (or nothing to revoke)")
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED: refreshToken missing",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.VALIDATION_FAILED)))
    public ResponseEntity<Void> logout(@Valid @RequestBody RefreshTokenRequest request) {
        auth.logout(request.refreshToken());
        return ResponseEntity.noContent().build();
    }

    private static LoginResponse toResponse(AuthTokens tokens) {
        return new LoginResponse(tokens.accessToken().value(), "Bearer",
                tokens.accessToken().expiresAt().toEpochMilli(), tokens.refreshToken(),
                tokens.refreshExpiresAt().toEpochMilli(), tokens.user());
    }
}
