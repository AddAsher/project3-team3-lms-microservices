package com.syskan.lms.identity.domain;

/** The three platform roles (HLD §4.9). Stored by name in {@code roles.name}; sent in the token's {@code roles} claim. */
public enum RoleName {
    ADMIN,
    TRAINER,
    LEARNER
}
