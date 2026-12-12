package com.syskan.lms.content.api;

import static org.hamcrest.Matchers.startsWith;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.syskan.lms.content.support.AbstractIntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** P3-CN-001 modules and lessons: contracts/openapi/content-service.yaml, end to end on real Postgres. */
class ModuleAndLessonApiTest extends AbstractIntegrationTest {

    static final UUID OWNER = UUID.randomUUID();
    static final UUID OTHER_TRAINER = UUID.randomUUID();
    static final UUID ADMIN = UUID.randomUUID();
    static final UUID LEARNER = UUID.randomUUID();

    UUID courseId;

    @BeforeEach
    void publishedCourseOwnedByOwner() {
        courseId = givenCourse("PUBLISHED", OWNER);
    }

    // ---- helpers -------------------------------------------------------------------------

    ResultActions createModule(UUID course, String title, UUID user, String... roles) throws Exception {
        return mvc.perform(post("/api/v1/courses/{id}/modules", course).with(as(user, roles))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\"}"));
    }

    UUID moduleId(String title) throws Exception {
        String json = createModule(courseId, title, OWNER, "TRAINER").andReturn().getResponse().getContentAsString();
        return UUID.fromString(JsonPath.read(json, "$.id"));
    }

    ResultActions createLesson(UUID module, String body, UUID user, String... roles) throws Exception {
        return mvc.perform(post("/api/v1/modules/{id}/lessons", module).with(as(user, roles))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    UUID lessonId(UUID module, String title) throws Exception {
        String json = createLesson(module, "{\"title\":\"" + title + "\",\"bodyText\":\"text of " + title + "\"}",
                OWNER, "TRAINER").andReturn().getResponse().getContentAsString();
        return UUID.fromString(JsonPath.read(json, "$.id"));
    }

    ResultActions reorder(String path, UUID id, String body, UUID user, String... roles) throws Exception {
        return mvc.perform(patch(path, id).with(as(user, roles))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    ResultActions readContent(UUID course, UUID user, String... roles) throws Exception {
        return mvc.perform(get("/api/v1/courses/{id}/content", course).with(as(user, roles)));
    }

    // ---- create module -------------------------------------------------------------------

    @Nested
    class CreateModule {

        @Test
        void ownerAppendsModulesInOrder() throws Exception {
            createModule(courseId, "Intro", OWNER, "TRAINER")
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/v1/courses/" + courseId + "/content"))
                .andExpect(jsonPath("$.courseId").value(courseId.toString()))
                .andExpect(jsonPath("$.position").value(1))
                .andExpect(jsonPath("$.title").value("Intro"))
                .andExpect(jsonPath("$.createdAt").isNotEmpty());
            createModule(courseId, "Next", OWNER, "TRAINER")
                .andExpect(jsonPath("$.position").value(2));
        }

        @Test
        void adminMayAuthorAnyCourse() throws Exception {
            createModule(courseId, "By admin", ADMIN, "ADMIN").andExpect(status().isCreated());
        }

        @Test
        void draftCourseCanBeAuthored() throws Exception {
            UUID draft = givenCourse("DRAFT", OWNER);
            createModule(draft, "Early", OWNER, "TRAINER").andExpect(status().isCreated());
        }

        @Test
        void blankTitleIs400WithFieldError() throws Exception {
            createModule(courseId, " ", OWNER, "TRAINER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("title"));
        }

        @Test
        void unknownPropertyIs400() throws Exception {
            mvc.perform(post("/api/v1/courses/{id}/modules", courseId).with(as(OWNER, "TRAINER"))
                    .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"x\",\"position\":3}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        }

        @Test
        void learnerIs403() throws Exception {
            createModule(courseId, "x", LEARNER, "LEARNER")
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        }

        @Test
        void otherTrainerIs403() throws Exception {
            createModule(courseId, "x", OTHER_TRAINER, "TRAINER").andExpect(status().isForbidden());
        }

        @Test
        void courseWithoutKnownOwnerIs403ForTrainers() throws Exception {
            UUID unowned = givenCourse("PUBLISHED", null);
            createModule(unowned, "x", OWNER, "TRAINER").andExpect(status().isForbidden());
        }

        @Test
        void unknownCourseIs404() throws Exception {
            createModule(UUID.randomUUID(), "x", OWNER, "TRAINER")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("COURSE_NOT_FOUND"));
        }

        @Test
        void archivedCourseIs409() throws Exception {
            UUID archived = givenCourse("ARCHIVED", OWNER);
            createModule(archived, "x", OWNER, "TRAINER")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("COURSE_ARCHIVED"));
        }

        @Test
        void tokenWithNonUuidSubjectIs401() throws Exception {
            mvc.perform(post("/api/v1/courses/{id}/modules", courseId)
                    .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors
                        .jwt().jwt(j -> j.subject("not-a-uuid"))
                        .authorities(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_TRAINER")))
                    .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"x\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
        }
    }

    // ---- create lesson -------------------------------------------------------------------

    @Nested
    class CreateLesson {

        @Test
        void ownerAppendsLessonsRequiredByDefault() throws Exception {
            UUID module = moduleId("M1");
            createLesson(module, "{\"title\":\"L1\",\"bodyText\":\"Hello\"}", OWNER, "TRAINER")
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", startsWith("/api/v1/lessons/")))
                .andExpect(jsonPath("$.moduleId").value(module.toString()))
                .andExpect(jsonPath("$.courseId").value(courseId.toString()))
                .andExpect(jsonPath("$.position").value(1))
                .andExpect(jsonPath("$.bodyText").value("Hello"))
                .andExpect(jsonPath("$.required").value(true));
            createLesson(module, "{\"title\":\"L2\",\"bodyText\":\"Extra\",\"required\":false}", OWNER, "TRAINER")
                .andExpect(jsonPath("$.position").value(2))
                .andExpect(jsonPath("$.required").value(false));
        }

        @Test
        void explicitRequiredTrueIsKept() throws Exception {
            UUID module = moduleId("M1");
            createLesson(module, "{\"title\":\"L\",\"bodyText\":\"t\",\"required\":true}", OWNER, "TRAINER")
                .andExpect(jsonPath("$.required").value(true));
        }

        @Test
        void missingBodyIs400() throws Exception {
            UUID module = moduleId("M1");
            createLesson(module, "{\"title\":\"L\"}", OWNER, "TRAINER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("bodyText"));
        }

        @Test
        void unknownModuleIs404() throws Exception {
            createLesson(UUID.randomUUID(), "{\"title\":\"L\",\"bodyText\":\"t\"}", OWNER, "TRAINER")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("MODULE_NOT_FOUND"));
        }

        @Test
        void otherTrainerIs403() throws Exception {
            UUID module = moduleId("M1");
            createLesson(module, "{\"title\":\"L\",\"bodyText\":\"t\"}", OTHER_TRAINER, "TRAINER")
                .andExpect(status().isForbidden());
        }
    }

    // ---- reorder -------------------------------------------------------------------------

    @Nested
    class Reorder {

        @Test
        void moveLastModuleToFirst() throws Exception {
            UUID a = moduleId("A");
            UUID b = moduleId("B");
            UUID c = moduleId("C");
            reorder("/api/v1/modules/{id}/order", c, "{\"position\":1}", OWNER, "TRAINER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.modules[*].title").value(org.hamcrest.Matchers.contains("C", "A", "B")))
                .andExpect(jsonPath("$.modules[*].position").value(org.hamcrest.Matchers.contains(1, 2, 3)));
            readContent(courseId, OWNER, "TRAINER")
                .andExpect(jsonPath("$.modules[*].id").value(
                        org.hamcrest.Matchers.contains(c.toString(), a.toString(), b.toString())));
        }

        @Test
        void moveFirstLessonToLast() throws Exception {
            UUID module = moduleId("M");
            UUID first = lessonId(module, "L1");
            lessonId(module, "L2");
            lessonId(module, "L3");
            reorder("/api/v1/lessons/{id}/order", first, "{\"position\":3}", OWNER, "TRAINER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.modules[0].lessons[*].title").value(org.hamcrest.Matchers.contains("L2", "L3", "L1")));
        }

        @Test
        void positionPastTheEndIs400() throws Exception {
            UUID a = moduleId("A");
            moduleId("B");
            reorder("/api/v1/modules/{id}/order", a, "{\"position\":3}", OWNER, "TRAINER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }

        @Test
        void positionZeroIs400() throws Exception {
            UUID a = moduleId("A");
            reorder("/api/v1/modules/{id}/order", a, "{\"position\":0}", OWNER, "TRAINER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("position"));
        }

        @Test
        void unknownModuleIs404() throws Exception {
            reorder("/api/v1/modules/{id}/order", UUID.randomUUID(), "{\"position\":1}", OWNER, "TRAINER")
                .andExpect(status().isNotFound());
        }

        @Test
        void unknownLessonIs404() throws Exception {
            reorder("/api/v1/lessons/{id}/order", UUID.randomUUID(), "{\"position\":1}", OWNER, "TRAINER")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("LESSON_NOT_FOUND"));
        }

        @Test
        void archivedCourseIs409() throws Exception {
            UUID a = moduleId("A");
            jdbc.update("UPDATE course_ref SET status = 'ARCHIVED' WHERE course_id = ?", courseId);
            reorder("/api/v1/modules/{id}/order", a, "{\"position\":1}", OWNER, "TRAINER")
                .andExpect(status().isConflict());
        }
    }

    // ---- read ----------------------------------------------------------------------------

    @Nested
    class Read {

        UUID lesson;

        @BeforeEach
        void contentExists() throws Exception {
            UUID module = moduleId("M");
            lesson = lessonId(module, "L1");
        }

        @Test
        void ownerSeesOutlineWithoutBodies() throws Exception {
            readContent(courseId, OWNER, "TRAINER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.courseId").value(courseId.toString()))
                .andExpect(jsonPath("$.courseStatus").value("PUBLISHED"))
                .andExpect(jsonPath("$.modules", hasSize(1)))
                .andExpect(jsonPath("$.modules[0].lessons[0].title").value("L1"))
                .andExpect(jsonPath("$.modules[0].lessons[0].required").value(true))
                .andExpect(jsonPath("$.modules[0].lessons[0].bodyText").doesNotExist());
        }

        @Test
        void moduleWithoutLessonsHasEmptyList() throws Exception {
            moduleId("Empty");
            readContent(courseId, ADMIN, "ADMIN")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.modules[1].lessons", hasSize(0)));
        }

        @Test
        void confirmedLearnerMayRead() throws Exception {
            givenEnrolment(courseId, LEARNER, "CONFIRMED");
            readContent(courseId, LEARNER, "LEARNER").andExpect(status().isOk());
        }

        @Test
        void completedLearnerMayStillRead() throws Exception {
            givenEnrolment(courseId, LEARNER, "COMPLETED");
            readContent(courseId, LEARNER, "LEARNER").andExpect(status().isOk());
        }

        @Test
        void pendingLearnerIs403() throws Exception {
            givenEnrolment(courseId, LEARNER, "PENDING");
            readContent(courseId, LEARNER, "LEARNER").andExpect(status().isForbidden());
        }

        @Test
        void notEnrolledLearnerIs403() throws Exception {
            readContent(courseId, LEARNER, "LEARNER").andExpect(status().isForbidden());
        }

        @Test
        void otherTrainerIs403() throws Exception {
            readContent(courseId, OTHER_TRAINER, "TRAINER").andExpect(status().isForbidden());
        }

        @Test
        void tokenWithoutRolesIs403() throws Exception {
            readContent(courseId, LEARNER).andExpect(status().isForbidden());
        }

        @Test
        void unknownCourseIs404() throws Exception {
            readContent(UUID.randomUUID(), ADMIN, "ADMIN").andExpect(status().isNotFound());
        }

        @Test
        void malformedCourseIdIs400() throws Exception {
            mvc.perform(get("/api/v1/courses/not-a-uuid/content").with(as(ADMIN, "ADMIN")))
                .andExpect(status().isBadRequest());
        }

        @Test
        void enrolledLearnerReadsLessonText() throws Exception {
            givenEnrolment(courseId, LEARNER, "CONFIRMED");
            mvc.perform(get("/api/v1/lessons/{id}", lesson).with(as(LEARNER, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(lesson.toString()))
                .andExpect(jsonPath("$.courseId").value(courseId.toString()))
                .andExpect(jsonPath("$.bodyText").value("text of L1"));
        }

        @Test
        void notEnrolledLearnerCannotReadLesson() throws Exception {
            mvc.perform(get("/api/v1/lessons/{id}", lesson).with(as(LEARNER, "LEARNER")))
                .andExpect(status().isForbidden());
        }

        @Test
        void unknownLessonIs404() throws Exception {
            mvc.perform(get("/api/v1/lessons/{id}", UUID.randomUUID()).with(as(OWNER, "TRAINER")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("LESSON_NOT_FOUND"));
        }
    }
}
