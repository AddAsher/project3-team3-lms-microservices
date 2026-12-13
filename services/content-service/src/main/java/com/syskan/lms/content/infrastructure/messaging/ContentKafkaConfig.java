package com.syskan.lms.content.infrastructure.messaging;

import org.apache.kafka.common.TopicPartition;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.util.backoff.FixedBackOff;

/**
 * Kafka wiring, same pattern as course-service. A record that keeps failing is retried 3 times,
 * one second apart, then sent to {@code <topic>.DLT} (created by infra/kafka/create-topics.sh)
 * so it doesn't block the events behind it. A malformed event ({@link IllegalArgumentException})
 * goes to the dead-letter topic at once: retrying can't fix it.
 *
 * <p>Switched off with {@code lms.content.kafka.enabled=false} (the "test" profile).
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "lms.content.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class ContentKafkaConfig {

    @Bean
    DefaultErrorHandler contentKafkaErrorHandler(KafkaTemplate<String, String> kafka) {
        DeadLetterPublishingRecoverer recoverer = new DeadLetterPublishingRecoverer(kafka,
                (record, error) -> new TopicPartition(record.topic() + ".DLT", record.partition()));
        recoverer.setFailIfSendResultIsError(true);
        DefaultErrorHandler handler = new DefaultErrorHandler(recoverer, new FixedBackOff(1_000L, 3L));
        handler.addNotRetryableExceptions(IllegalArgumentException.class);
        return handler;
    }
}
