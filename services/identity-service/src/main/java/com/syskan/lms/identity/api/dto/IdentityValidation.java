package com.syskan.lms.identity.api.dto;

/**
 * Validation rules shared by the identity request records (from P2, which mirrored the frontend's
 * {@code validation.ts}, so both sides show the same messages).
 */
public final class IdentityValidation {

    /** something@something.something (surrounding spaces are trimmed later). */
    public static final String EMAIL_PATTERN = "^\\s*[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\s*$";
    /** 2-50 characters once trimmed (the database column is VARCHAR(50)). */
    public static final String NAME_PATTERN = "^\\s*\\S.{0,48}\\S\\s*$";
    /** At least one letter and one number. */
    public static final String PASSWORD_PATTERN = "^(?=.*[A-Za-z])(?=.*\\d).*$";
    /** BCrypt only uses the first 72 bytes of a password. */
    public static final int PASSWORD_MAX = 72;

    public static final String EMAIL_REQUIRED = "Email is required";
    public static final String EMAIL_INVALID = "Enter a valid email address";
    public static final String EMAIL_TOO_LONG = "Email must be at most 254 characters";
    public static final String FIRST_NAME_REQUIRED = "First name is required";
    public static final String FIRST_NAME_LENGTH = "First name must be 2–50 characters";
    public static final String LAST_NAME_REQUIRED = "Last name is required";
    public static final String LAST_NAME_LENGTH = "Last name must be 2–50 characters";
    public static final String PASSWORD_REQUIRED = "Password is required";
    public static final String PASSWORD_TOO_SHORT = "Password must be at least 8 characters";
    public static final String PASSWORD_TOO_LONG = "Password must be at most 72 characters";
    public static final String PASSWORD_WEAK = "Password must contain at least one letter and one number";

    private IdentityValidation() {
    }
}
