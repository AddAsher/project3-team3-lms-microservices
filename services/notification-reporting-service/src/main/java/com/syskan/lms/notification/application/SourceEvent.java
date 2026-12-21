package com.syskan.lms.notification.application;

import java.time.Instant;
import java.util.UUID;

/** The event a notification comes from: its id (for deduplication), type and time (shown to the user). */
public record SourceEvent(UUID id, String type, Instant occurredAt) {}
