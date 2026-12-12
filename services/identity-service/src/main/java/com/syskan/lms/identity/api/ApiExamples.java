package com.syskan.lms.identity.api;

/** Example bodies for the Swagger docs of the identity endpoints (shapes from HLD §4.8). */
final class ApiExamples {

    private static final String TRACE = "\"traceId\": \"4bf92f3577b34da6a3ce929d0e0e4736\"";

    static final String USER = """
            {"id": "00000000-0000-4000-8000-000000000008", "email": "learner1@lms.test", "firstName": "Elena",
             "lastName": "Novak", "roles": ["LEARNER"], "status": "ACTIVE",
             "createdAt": "2026-09-09T09:00:00Z", "lastLoginAt": "2026-12-03T09:58:00Z"}""";

    static final String LOGIN_RESPONSE = """
            {"accessToken": "eyJraWQiOiJwWWNEIiwiYWxnIjoiUlMyNTYifQ.eyJzdWIiOiIuLi4ifQ.signature",
             "tokenType": "Bearer", "expiresAt": 1796378400000,
             "refreshToken": "Qm9iIGtub3dzIHRoaXMgaXMgbm90IGEgcmVhbCB0b2tlbg", "refreshExpiresAt": 1796982300000,
             "user": {"id": "00000000-0000-4000-8000-000000000001", "email": "admin1@lms.test",
                      "firstName": "Priya", "lastName": "Sharma", "roles": ["ADMIN"], "status": "ACTIVE",
                      "createdAt": "2026-09-02T09:00:00Z", "lastLoginAt": "2026-12-03T10:00:00Z"}}""";

    static final String USER_PAGE = """
            {"content": [{"id": "00000000-0000-4000-8000-000000000001", "email": "admin1@lms.test",
                          "firstName": "Priya", "lastName": "Sharma", "roles": ["ADMIN"], "status": "ACTIVE",
                          "createdAt": "2026-09-02T09:00:00Z", "lastLoginAt": null}],
             "page": 0, "size": 10, "totalElements": 27, "totalPages": 3}""";

    static final String VALIDATION_FAILED = """
            {"timestamp": "2026-12-03T10:00:00Z", "status": 400, "code": "VALIDATION_FAILED",
             "message": "Request validation failed", "path": "/api/v1/auth/register",
            """ + TRACE + """
            , "fieldErrors": [{"field": "password", "message": "Password must contain at least one letter and one number"}]}""";

    static final String BAD_REQUEST = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 400, \"code\": \"BAD_REQUEST\", "
            + "\"message\": \"Invalid pagination: page >= 0 and size 1-100\", \"path\": \"/api/v1/admin/users\", " + TRACE + ", \"fieldErrors\": []}";
    static final String INVALID_CREDENTIALS = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 401, \"code\": \"INVALID_CREDENTIALS\", "
            + "\"message\": \"Invalid email or password\", \"path\": \"/api/v1/auth/login\", " + TRACE + ", \"fieldErrors\": []}";
    static final String ACCOUNT_INACTIVE = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 403, \"code\": \"ACCOUNT_INACTIVE\", "
            + "\"message\": \"This account is inactive\", \"path\": \"/api/v1/auth/login\", " + TRACE + ", \"fieldErrors\": []}";
    static final String ACCOUNT_LOCKED = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 423, \"code\": \"ACCOUNT_LOCKED\", "
            + "\"message\": \"Too many failed logins. Try again later\", \"path\": \"/api/v1/auth/login\", " + TRACE + ", \"fieldErrors\": []}";
    static final String INVALID_REFRESH_TOKEN = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 401, \"code\": \"INVALID_REFRESH_TOKEN\", "
            + "\"message\": \"Refresh token is invalid or expired\", \"path\": \"/api/v1/auth/refresh\", " + TRACE + ", \"fieldErrors\": []}";
    static final String UNAUTHORIZED = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 401, \"code\": \"UNAUTHORIZED\", "
            + "\"message\": \"Authentication required\", \"path\": \"/api/v1/users/me\", " + TRACE + ", \"fieldErrors\": []}";
    static final String FORBIDDEN = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 403, \"code\": \"FORBIDDEN\", "
            + "\"message\": \"Access denied\", \"path\": \"/api/v1/admin/users\", " + TRACE + ", \"fieldErrors\": []}";
    static final String NOT_FOUND = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 404, \"code\": \"NOT_FOUND\", "
            + "\"message\": \"User 00000000-0000-4000-8000-000000000099 not found\", \"path\": \"/api/v1/admin/users/00000000-0000-4000-8000-000000000099\", " + TRACE + ", \"fieldErrors\": []}";
    static final String EMAIL_EXISTS = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 409, \"code\": \"EMAIL_EXISTS\", "
            + "\"message\": \"An account with this email already exists\", \"path\": \"/api/v1/auth/register\", " + TRACE + ", \"fieldErrors\": []}";
    static final String LAST_ADMIN = "{\"timestamp\": \"2026-12-03T10:00:00Z\", \"status\": 409, \"code\": \"LAST_ADMIN\", "
            + "\"message\": \"The last active admin can't be demoted or deactivated\", \"path\": \"/api/v1/admin/users/00000000-0000-4000-8000-000000000002/roles\", " + TRACE + ", \"fieldErrors\": []}";

    static final String INVALID_CURRENT_PASSWORD = """
            {"timestamp": "2026-12-03T10:00:00Z", "status": 400, "code": "INVALID_CURRENT_PASSWORD",
             "message": "Current password is incorrect", "path": "/api/v1/users/me/password",
            """ + TRACE + """
            , "fieldErrors": [{"field": "currentPassword", "message": "Current password is incorrect"}]}""";

    static final String CANNOT_MODIFY_SELF = """
            {"timestamp": "2026-12-03T10:00:00Z", "status": 400, "code": "CANNOT_MODIFY_SELF",
             "message": "You cannot change your own roles",
             "path": "/api/v1/admin/users/00000000-0000-4000-8000-000000000001/roles",
            """ + TRACE + """
            , "fieldErrors": [{"field": "roles", "message": "You cannot change your own roles"}]}""";

    private ApiExamples() {
    }
}
