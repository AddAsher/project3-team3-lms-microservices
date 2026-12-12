package com.syskan.lms.course.domain;

import com.syskan.lms.course.common.ConflictException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CourseTest {
    @Test
    void supportsOnlyTheForwardLifecycle() {
        UUID owner = UUID.randomUUID();
        UUID category = UUID.randomUUID();
        Course course = new Course(owner, null, "Title", "Description", "BEGINNER");

        assertThat(course.getId()).isNotNull();
        assertThat(course.getTrainerId()).isEqualTo(owner);
        assertThat(course.getStatus()).isEqualTo(Course.Status.DRAFT);
        assertThat(course.getPublishedAt()).isNull();
        assertThatThrownBy(course::archive).isInstanceOf(ConflictException.class);

        course.edit(category, "Updated", "Details", "ADVANCED");
        assertThat(course.getCategoryId()).isEqualTo(category);
        assertThat(course.getTitle()).isEqualTo("Updated");
        assertThat(course.getDescription()).isEqualTo("Details");
        assertThat(course.getLevel()).isEqualTo("ADVANCED");

        course.publish();
        assertThat(course.getStatus()).isEqualTo(Course.Status.PUBLISHED);
        assertThat(course.getPublishedAt()).isNotNull();
        assertThatThrownBy(course::publish).isInstanceOf(ConflictException.class);

        course.archive();
        assertThat(course.getStatus()).isEqualTo(Course.Status.ARCHIVED);
        assertThatThrownBy(course::archive).isInstanceOf(ConflictException.class);
        assertThatThrownBy(course::publish).isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> course.edit(null, "Title", "Details", "BEGINNER"))
                .isInstanceOf(ConflictException.class);
    }
}
