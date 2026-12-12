package com.syskan.lms.identity.api;

import java.util.UUID;

import com.syskan.lms.identity.api.dto.PageResponse;
import com.syskan.lms.identity.api.dto.UpdateRolesRequest;
import com.syskan.lms.identity.api.dto.UpdateStatusRequest;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.application.AdminUserService;
import com.syskan.lms.identity.common.ErrorResponse;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.UserStatus;
import com.syskan.lms.identity.security.CurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN: list users, read one, change roles and status. */
@RestController
@RequestMapping("/api/v1/admin/users")
@Tag(name = "Admin: users", description = "ADMIN only: find users, change their roles and status")
@PreAuthorize("hasRole('ADMIN')")
@ApiResponse(responseCode = "401", description = "UNAUTHORIZED: no token, or an invalid or expired one",
        content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                examples = @ExampleObject(value = ApiExamples.UNAUTHORIZED)))
@ApiResponse(responseCode = "403", description = "FORBIDDEN: not an ADMIN",
        content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                examples = @ExampleObject(value = ApiExamples.FORBIDDEN)))
public class AdminUserController {

    private final AdminUserService admin;

    public AdminUserController(AdminUserService admin) {
        this.admin = admin;
    }

    @GetMapping
    @Operation(summary = "List users", description = "Roles: ADMIN. Oldest first. Filters combine with AND.")
    @ApiResponse(responseCode = "200", description = "One page of users",
            content = @Content(examples = @ExampleObject(value = ApiExamples.USER_PAGE)))
    @ApiResponse(responseCode = "400", description = "BAD_REQUEST (page < 0, size not 1-100) or INVALID_PARAMETER "
            + "(unknown role or status)", content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.BAD_REQUEST)))
    public PageResponse<UserResponse> list(
            @Parameter(description = "Page number, from 0") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size, 1-100") @RequestParam(defaultValue = "10") int size,
            @Parameter(description = "Part of the email, first or last name (case ignored)")
            @RequestParam(required = false) String search,
            @RequestParam(required = false) RoleName role,
            @RequestParam(required = false) UserStatus status) {
        return admin.list(page, size, search, role, status);
    }

    @GetMapping("/{id}")
    @Operation(summary = "One user", description = "Roles: ADMIN.")
    @ApiResponse(responseCode = "200", description = "The user",
            content = @Content(schema = @Schema(implementation = UserResponse.class),
                    examples = @ExampleObject(value = ApiExamples.USER)))
    @ApiResponse(responseCode = "400", description = "INVALID_PARAMETER: id is not a UUID",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class)))
    @ApiResponse(responseCode = "404", description = "NOT_FOUND",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.NOT_FOUND)))
    public UserResponse get(@PathVariable UUID id) {
        return admin.get(id);
    }

    @PatchMapping("/{id}/roles")
    @Operation(summary = "Replace a user's roles",
            description = "Roles: ADMIN. Body {\"roles\": [...]}, not empty. Not on yourself; the last active admin "
                    + "keeps ADMIN. Signs the user out (refresh tokens revoked); their current access token keeps "
                    + "the old roles until it expires (at most 15 minutes).")
    @ApiResponse(responseCode = "200", description = "The updated user",
            content = @Content(schema = @Schema(implementation = UserResponse.class),
                    examples = @ExampleObject(value = ApiExamples.USER)))
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED (empty or unknown role) or "
            + "CANNOT_MODIFY_SELF", content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.CANNOT_MODIFY_SELF)))
    @ApiResponse(responseCode = "404", description = "NOT_FOUND",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.NOT_FOUND)))
    @ApiResponse(responseCode = "409", description = "LAST_ADMIN, or CONCURRENT_MODIFICATION",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.LAST_ADMIN)))
    public UserResponse replaceRoles(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody UpdateRolesRequest request) {
        return admin.replaceRoles(CurrentUser.id(jwt), id, request.roles());
    }

    @PatchMapping("/{id}/status")
    @Operation(summary = "Activate or deactivate a user",
            description = "Roles: ADMIN. Body {\"status\": \"ACTIVE\" | \"INACTIVE\"}. Not on yourself; the last "
                    + "active admin can't be deactivated. Signs the user out. Activating also clears a login lockout.")
    @ApiResponse(responseCode = "200", description = "The updated user",
            content = @Content(schema = @Schema(implementation = UserResponse.class),
                    examples = @ExampleObject(value = ApiExamples.USER)))
    @ApiResponse(responseCode = "400", description = "VALIDATION_FAILED or CANNOT_MODIFY_SELF",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.CANNOT_MODIFY_SELF)))
    @ApiResponse(responseCode = "404", description = "NOT_FOUND",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.NOT_FOUND)))
    @ApiResponse(responseCode = "409", description = "LAST_ADMIN, or CONCURRENT_MODIFICATION",
            content = @Content(schema = @Schema(implementation = ErrorResponse.class),
                    examples = @ExampleObject(value = ApiExamples.LAST_ADMIN)))
    public UserResponse changeStatus(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody UpdateStatusRequest request) {
        return admin.changeStatus(CurrentUser.id(jwt), id, request.status());
    }
}
