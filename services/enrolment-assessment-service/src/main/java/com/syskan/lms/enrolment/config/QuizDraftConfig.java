package com.syskan.lms.enrolment.config;

import java.time.Duration;
import io.github.resilience4j.bulkhead.Bulkhead;
import io.github.resilience4j.bulkhead.BulkheadConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration
public class QuizDraftConfig {
    @Bean
    Bulkhead quizModelBulkhead(
            @Value("${resilience4j.bulkhead.instances.quizModel.maxConcurrentCalls}") int maxConcurrentCalls,
            @Value("${resilience4j.bulkhead.instances.quizModel.maxWaitDuration}") Duration maxWaitDuration) {
        return Bulkhead.of("quizModel", BulkheadConfig.custom()
                .maxConcurrentCalls(maxConcurrentCalls)
                .maxWaitDuration(maxWaitDuration)
                .build());
    }

    @Bean("quizContentClient")
    RestClient quizContentClient(RestClient.Builder builder,
            @Value("${CONTENT_SERVICE_URL:http://localhost:8083}") String url) {
        return client(builder, url);
    }

    @Bean("quizCourseClient")
    RestClient quizCourseClient(RestClient.Builder builder,
            @Value("${COURSE_SERVICE_URL:http://localhost:8082}") String url) {
        return client(builder, url);
    }

    private RestClient client(RestClient.Builder builder, String url) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(2));
        factory.setReadTimeout(Duration.ofSeconds(2));
        return builder.clone().baseUrl(url).requestFactory(factory).build();
    }
}
