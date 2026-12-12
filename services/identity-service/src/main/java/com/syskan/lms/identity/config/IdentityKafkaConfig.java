package com.syskan.lms.identity.config;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Turns on the scheduled outbox relay. Off with {@code lms.identity.kafka.enabled=false}, the same switch
 * style as course-service, so unit and integration tests run without a broker. Producer settings
 * ({@code KAFKA_BOOTSTRAP_SERVERS}, {@code acks=all}) are in application.yml.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "lms.identity.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class IdentityKafkaConfig {
}
