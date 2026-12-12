package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.common.ApiException;
import org.springframework.http.HttpStatus;

public class QuizDraftUnavailableException extends ApiException {
    public QuizDraftUnavailableException(String message) {
        super(HttpStatus.SERVICE_UNAVAILABLE, "QUIZ_DRAFT_UNAVAILABLE", message);
    }
}
