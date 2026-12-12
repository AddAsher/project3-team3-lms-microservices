package com.syskan.lms.course.infrastructure;

import com.syskan.lms.course.application.CourseValidationService;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "lms.course.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class CourseValidationListener {
    private final CourseValidationService validation;
    private final KafkaTemplate<String, String> kafka;

    public CourseValidationListener(CourseValidationService validation, KafkaTemplate<String, String> kafka) {
        this.validation = validation;
        this.kafka = kafka;
    }

    @KafkaListener(topics = "lms.saga.enrolment.commands", groupId = "course-validation")
    public void handle(ConsumerRecord<String, String> command)
            throws ExecutionException, InterruptedException, TimeoutException {
        var reply = validation.validate(command.key(), command.value());
        kafka.send("lms.saga.enrolment.replies", reply.key(), reply.value()).get(10, TimeUnit.SECONDS);
    }
}
