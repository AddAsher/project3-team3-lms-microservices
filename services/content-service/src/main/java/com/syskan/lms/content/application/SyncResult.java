package com.syskan.lms.content.application;

/** What a consumer did with an event from another service. */
public enum SyncResult {
    /** The local copy now reflects the event. */
    APPLIED,
    /** The event was handled before (redelivery); nothing changed. */
    DUPLICATE,
    /** A newer event was already applied; the event was recorded but changed nothing. */
    STALE
}
