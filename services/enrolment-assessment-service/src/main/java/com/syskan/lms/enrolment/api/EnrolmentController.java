package com.syskan.lms.enrolment.api;

import com.syskan.lms.enrolment.application.EnrolmentService;
import com.syskan.lms.enrolment.api.dto.EnrolmentResponse;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class EnrolmentController {
    private final EnrolmentService enrolments;

    public EnrolmentController(EnrolmentService enrolments) {
        this.enrolments = enrolments;
    }

    @PostMapping("/courses/{courseId}/enrolments")
    @PreAuthorize("hasRole('LEARNER')")
    public ResponseEntity<EnrolmentResponse> request(@PathVariable UUID courseId,
            JwtAuthenticationToken caller) {
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(enrolments.request(courseId, caller));
    }

    @GetMapping("/courses/{courseId}/enrolments/me")
    @PreAuthorize("hasRole('LEARNER')")
    public EnrolmentResponse getForCourse(@PathVariable UUID courseId, JwtAuthenticationToken caller) {
        return enrolments.getForCourse(courseId, caller);
    }

    @GetMapping("/enrolments/me")
    @PreAuthorize("hasRole('LEARNER')")
    public List<EnrolmentResponse> listMine(JwtAuthenticationToken caller) {
        return enrolments.listMine(caller);
    }

    @GetMapping("/enrolments/{id}")
    @PreAuthorize("hasAnyRole('LEARNER','ADMIN')")
    public EnrolmentResponse get(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return enrolments.get(id, caller);
    }

    @DeleteMapping("/enrolments/{id}")
    @PreAuthorize("hasRole('LEARNER')")
    public EnrolmentResponse withdraw(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return enrolments.withdraw(id, caller);
    }
}
