package com.syskan.lms.gateway;

/** Header names the gateway sets or removes. */
public final class GatewayHeaders {

    /** The caller's user id ({@code sub} of the validated token), set by the gateway for the service. */
    public static final String USER_ID = "X-User-Id";

    /** The caller's roles from the validated token, comma-separated, set by the gateway for the service. */
    public static final String USER_ROLES = "X-User-Roles";

    /** On a 401, 403, 429 or 503 the gateway produced itself (the request never reached a service). */
    public static final String REJECTED_BY = "X-Rejected-By";

    /** The value of {@link #REJECTED_BY}. */
    public static final String GATEWAY = "api-gateway";

    private GatewayHeaders() {
    }
}
