package com.syskan.lms.content.domain;

/** Enrolment status as published by enrolment-assessment-service. */
public enum EnrolmentStatus {
    PENDING,
    CONFIRMED,
    REJECTED,
    COMPLETED,
    WITHDRAWN;

    /** A learner may study the course once enrolment is confirmed, and keeps access after completing it. */
    public boolean grantsAccess() {
        return this == CONFIRMED || this == COMPLETED;
    }
}
