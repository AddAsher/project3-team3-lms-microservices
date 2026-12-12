package com.syskan.lms.identity.domain;

/** Account status (FR-005). An INACTIVE user cannot log in or refresh a token. */
public enum UserStatus {
    ACTIVE,
    INACTIVE
}
