package com.syskan.lms.content.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.syskan.lms.content.application.CourseAccess;
import com.syskan.lms.content.common.ForbiddenException;
import com.syskan.lms.content.domain.CourseEnrolment;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.CourseStatus;
import com.syskan.lms.content.domain.EnrolmentStatus;
import com.syskan.lms.content.security.Caller;
import com.syskan.lms.content.support.AbstractIntegrationTest;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

/** Entities map onto the Flyway schema (ddl-auto is validate), and the projections round-trip. */
class PersistenceMappingTest extends AbstractIntegrationTest {

    @Autowired
    CourseRefRepository courses;

    @Autowired
    CourseEnrolmentRepository enrolments;

    @Autowired
    CourseModuleRepository modules;

    @Autowired
    CourseAccess access;

    @Autowired
    TransactionTemplate tx;

    @Test
    void courseRefRoundTrips() {
        UUID id = UUID.randomUUID();
        UUID trainer = UUID.randomUUID();
        courses.save(new CourseRef(id, CourseStatus.PUBLISHED, trainer, Instant.now()));

        CourseRef saved = courses.findById(id).orElseThrow();
        assertThat(saved.getStatus()).isEqualTo(CourseStatus.PUBLISHED);
        assertThat(saved.getTrainerId()).isEqualTo(trainer);
        assertThat(saved.isOwnedBy(trainer)).isTrue();
        assertThat(saved.isArchived()).isFalse();
        assertThat(saved.getVersion()).isZero();
    }

    @Test
    void enrolmentProjectionRoundTrips() {
        UUID course = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        enrolments.save(new CourseEnrolment(course, learner, EnrolmentStatus.CONFIRMED, Instant.now()));

        assertThat(enrolments.findByCourseIdAndLearnerId(course, learner))
                .get().extracting(CourseEnrolment::getStatus).isEqualTo(EnrolmentStatus.CONFIRMED);
        assertThat(enrolments.findById(new CourseEnrolment.Key(course, learner))).isPresent();
    }

    @Test
    void moduleRecordsItsAuthor() {
        UUID trainer = UUID.randomUUID();
        UUID course = givenCourse("PUBLISHED", trainer);
        CourseModule saved = modules.save(new CourseModule(course, 1, "Intro", "Start here", trainer));

        assertThat(modules.findById(saved.getId())).get()
                .extracting(CourseModule::getCreatedBy).isEqualTo(trainer);
    }

    @Test
    void nonAuthorRoleCannotAuthorEvenIfControllerCheckIsBypassed() {
        UUID course = givenCourse("PUBLISHED", UUID.randomUUID());
        Caller learner = new Caller(UUID.randomUUID(), Set.of(Caller.LEARNER));

        assertThatThrownBy(() -> tx.executeWithoutResult(s -> access.forAuthoring(course, learner)))
                .isInstanceOf(ForbiddenException.class);
    }
}
