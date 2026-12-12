package com.syskan.lms.identity.domain;

/** Actions written to {@code audit_log} and the {@code AUDIT} logger (NFR-017, HLD §4.11). */
public enum AuditAction {
    USER_REGISTERED,
    LOGIN_SUCCESS,
    LOGIN_FAILURE,
    ACCOUNT_LOCKED,
    PASSWORD_CHANGED,
    ROLES_CHANGED,
    USER_DEACTIVATED,
    USER_ACTIVATED,
    REFRESH_TOKEN_REUSE
}
