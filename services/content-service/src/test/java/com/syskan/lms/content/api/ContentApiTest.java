package com.syskan.lms.content.api;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.syskan.lms.content.ContentIntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Course content API (FR-009). Ported from the P2 monolith's ContentApiTest so the extracted service
 * behaves the same (P3-PLT-003), with UUID ids and P3's error body.
 */
class ContentApiTest extends ContentIntegrationTest {

    static final UUID TRAINER = UUID.randomUUID();
    static final UUID OTHER_TRAINER = UUID.randomUUID();
    static final UUID ADMIN = UUID.randomUUID();
    static final UUID LEARNER = UUID.randomUUID();

    UUID course;

    @BeforeEach
    void courseOwnedByTrainer() {
        course = givenCourse("PUBLISHED", TRAINER);
    }

    // ---- helpers -------------------------------------------------------------------------

    ResultActions sendAs(UUID user, String role, MockHttpServletRequestBuilder request, String body) throws Exception {
        return mockMvc.perform(request.with(as(user, role)).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return sendAs(TRAINER, "TRAINER", request, body);
    }

    ResultActions as(UUID user, String role, MockHttpServletRequestBuilder request) throws Exception {
        return mockMvc.perform(request.with(as(user, role)));
    }

    ResultActions outline() throws Exception {
        return as(TRAINER, "TRAINER", get("/api/v1/courses/{id}/modules", course));
    }

    static String lessonJson(String title, String type, String url, boolean required) {
        return "{\"title\":\"" + title + "\",\"lessonType\":\"" + type + "\",\"resourceUrl\":\"" + url
                + "\",\"durationMinutes\":10,\"description\":\"About " + title + "\",\"required\":" + required + "}";
    }

    UUID addModule(UUID courseId, String title) throws Exception {
        String json = send(post("/api/v1/courses/{id}/modules", courseId), "{\"title\":\"" + title + "\"}")
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(JsonPath.read(json, "$.id"));
    }

    UUID addLesson(UUID module, String title, boolean required) throws Exception {
        String json = send(post("/api/v1/modules/{id}/lessons", module),
                        lessonJson(title, "VIDEO", "https://example.com/" + title, required))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(JsonPath.read(json, "$.id"));
    }

    static String ids(UUID... ids) {
        StringBuilder json = new StringBuilder("{\"ids\":[");
        for (int i = 0; i < ids.length; i++) {
            json.append(i == 0 ? "" : ",").append('"').append(ids[i]).append('"');
        }
        return json.append("]}").toString();
    }

    // ---- outline, add, edit ---------------------------------------------------------------

    @Test
    void anEmptyCourseHasNoModules() throws Exception {
        outline().andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void addsModulesAndLessonsAndReturnsTheOutlineInOrder() throws Exception {
        send(post("/api/v1/courses/{id}/modules", course), "{\"title\":\"  Basics  \",\"description\":\"Start\"}")
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.courseId").value(course.toString()))
            .andExpect(jsonPath("$.title").value("Basics"))
            .andExpect(jsonPath("$.description").value("Start"))
            .andExpect(jsonPath("$.position").value(1))
            .andExpect(jsonPath("$.lessons", hasSize(0)));
        UUID second = addModule(course, "Second");
        UUID first = UUID.fromString(JsonPath.read(
                outline().andReturn().getResponse().getContentAsString(), "$[0].id"));
        send(post("/api/v1/modules/{id}/lessons", first), lessonJson("  Variables ", "ARTICLE", "https://a.io/v", true))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.moduleId").value(first.toString()))
            .andExpect(jsonPath("$.title").value("Variables"))
            .andExpect(jsonPath("$.lessonType").value("ARTICLE"))
            .andExpect(jsonPath("$.resourceUrl").value("https://a.io/v"))
            .andExpect(jsonPath("$.durationMinutes").value(10))
            .andExpect(jsonPath("$.description").value("About   Variables "))
            .andExpect(jsonPath("$.position").value(1))
            .andExpect(jsonPath("$.required").value(true));
        addLesson(first, "Loops", false);

        outline()
            .andExpect(jsonPath("$[*].id", contains(first.toString(), second.toString())))
            .andExpect(jsonPath("$[*].position", contains(1, 2)))
            .andExpect(jsonPath("$[0].lessons[*].title", contains("Variables", "Loops")))
            .andExpect(jsonPath("$[0].lessons[*].position", contains(1, 2)))
            .andExpect(jsonPath("$[0].lessons[1].required").value(false))
            .andExpect(jsonPath("$[1].lessons", hasSize(0)));
    }

    @Test
    void renamesAModuleAndEditsALesson() throws Exception {
        UUID module = addModule(course, "Old");
        UUID lesson = addLesson(module, "A", true);

        send(put("/api/v1/modules/{id}", module), "{\"title\":\"  Java Basics  \",\"description\":\"Start here\"}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.title").value("Java Basics"))
            .andExpect(jsonPath("$.description").value("Start here"))
            .andExpect(jsonPath("$.lessons[0].id").value(lesson.toString()));

        send(put("/api/v1/lessons/{id}", lesson),
                "{\"title\":\"B\",\"lessonType\":\"PDF\",\"resourceUrl\":\"https://b.io\",\"required\":false,"
                        + "\"bodyText\":\"Notes for AI drafting\"}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.title").value("B"))
            .andExpect(jsonPath("$.lessonType").value("PDF"))
            .andExpect(jsonPath("$.durationMinutes", nullValue()))
            .andExpect(jsonPath("$.required").value(false))
            .andExpect(jsonPath("$.position").value(1));

        as(TRAINER, "TRAINER", get("/api/v1/lessons/{id}", lesson))
            .andExpect(jsonPath("$.courseId").value(course.toString()))
            .andExpect(jsonPath("$.bodyText").value("Notes for AI drafting"));
    }

    // ---- reorder -------------------------------------------------------------------------

    @Test
    void reordersModulesAndLessons() throws Exception {
        UUID a = addModule(course, "A");
        UUID b = addModule(course, "B");
        UUID c = addModule(course, "C");
        UUID l1 = addLesson(a, "L1", true);
        UUID l2 = addLesson(a, "L2", true);

        send(put("/api/v1/courses/{id}/modules/order", course), ids(c, a, b))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].title", contains("C", "A", "B")))
            .andExpect(jsonPath("$[*].position", contains(1, 2, 3)));
        send(put("/api/v1/modules/{id}/lessons/order", a), ids(l2, l1))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].title", contains("L2", "L1")))
            .andExpect(jsonPath("$[*].position", contains(1, 2)));

        outline()
            .andExpect(jsonPath("$[*].id", contains(c.toString(), a.toString(), b.toString())))
            .andExpect(jsonPath("$[1].lessons[*].id", contains(l2.toString(), l1.toString())));
    }

    @Test
    void rejectsAReorderThatDoesNotListEveryItemExactlyOnce() throws Exception {
        UUID first = addModule(course, "First");
        UUID second = addModule(course, "Second");
        UUID a = addLesson(first, "A", true);
        UUID b = addLesson(first, "B", true);

        // missing one
        send(put("/api/v1/courses/{id}/modules/order", course), ids(first))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID_ORDER"))
            .andExpect(jsonPath("$.message").value("ids must list every module exactly once"));
        // repeated
        send(put("/api/v1/courses/{id}/modules/order", course), ids(first, first))
            .andExpect(status().isBadRequest());
        // an id from somewhere else
        send(put("/api/v1/modules/{id}/lessons/order", first), ids(a, UUID.randomUUID()))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.message").value("ids must list every lesson exactly once"));
        // empty
        send(put("/api/v1/modules/{id}/lessons/order", first), "{\"ids\":[]}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        // the order is unchanged after all those rejections
        outline()
            .andExpect(jsonPath("$[*].id", contains(first.toString(), second.toString())))
            .andExpect(jsonPath("$[0].lessons[*].id", contains(a.toString(), b.toString())));
    }

    // ---- delete --------------------------------------------------------------------------

    @Test
    void deletingALessonHidesItAndClosesTheGap() throws Exception {
        UUID module = addModule(course, "M");
        UUID a = addLesson(module, "A", true);
        UUID b = addLesson(module, "B", true);
        UUID c = addLesson(module, "C", true);

        as(TRAINER, "TRAINER", delete("/api/v1/lessons/{id}", b)).andExpect(status().isNoContent());

        outline()
            .andExpect(jsonPath("$[0].lessons[*].id", contains(a.toString(), c.toString())))
            .andExpect(jsonPath("$[0].lessons[*].position", contains(1, 2)));
        as(TRAINER, "TRAINER", get("/api/v1/lessons/{id}", b)).andExpect(status().isNotFound());
        // a new lesson goes after the remaining two, and positions stay unique
        addLesson(module, "D", true);
        outline().andExpect(jsonPath("$[0].lessons[*].position", contains(1, 2, 3)));
    }

    @Test
    void deletingAModuleHidesItAndItsLessons() throws Exception {
        UUID first = addModule(course, "First");
        UUID second = addModule(course, "Second");
        UUID third = addModule(course, "Third");
        UUID lesson = addLesson(second, "Inside", true);

        as(TRAINER, "TRAINER", delete("/api/v1/modules/{id}", second)).andExpect(status().isNoContent());

        outline()
            .andExpect(jsonPath("$[*].id", contains(first.toString(), third.toString())))
            .andExpect(jsonPath("$[*].position", contains(1, 2)));
        send(put("/api/v1/lessons/{id}", lesson), lessonJson("X", "VIDEO", "https://x.io", true))
            .andExpect(status().isNotFound());
        send(post("/api/v1/modules/{id}/lessons", second), lessonJson("X", "VIDEO", "https://x.io", true))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.message").value("Module " + second + " not found"));
        send(put("/api/v1/courses/{id}/modules/order", course), ids(third, first))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].title", contains("Third", "First")));
    }

    // ---- validation ----------------------------------------------------------------------

    @Test
    void validatesLessonsLikeTheFrontendForm() throws Exception {
        UUID module = addModule(course, "M");

        send(post("/api/v1/modules/{id}/lessons", module),
                "{\"title\":\" \",\"lessonType\":\"VIDEO\",\"resourceUrl\":\"javascript:alert(1)\","
                        + "\"durationMinutes\":0,\"required\":true}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
            .andExpect(jsonPath("$.fieldErrors[?(@.field == 'title')].message").value("Title is required"))
            .andExpect(jsonPath("$.fieldErrors[?(@.field == 'resourceUrl')].message")
                    .value("URL must start with http:// or https://"))
            .andExpect(jsonPath("$.fieldErrors[?(@.field == 'durationMinutes')].message")
                    .value("Duration must be a positive whole number"));

        send(post("/api/v1/modules/{id}/lessons", module), "{\"title\":\"A\",\"resourceUrl\":\"https://a.io\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors[?(@.field == 'lessonType')].message").value("Lesson type is required"));

        // "required" left out means required; HTTP:// in capitals is accepted.
        send(post("/api/v1/modules/{id}/lessons", module),
                "{\"title\":\"A\",\"lessonType\":\"PDF\",\"resourceUrl\":\"HTTPS://a.io\"}")
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.required").value(true))
            .andExpect(jsonPath("$.durationMinutes", nullValue()));

        send(post("/api/v1/modules/{id}/lessons", module),
                "{\"title\":\"A\",\"lessonType\":\"PODCAST\",\"resourceUrl\":\"https://a.io\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));

        send(post("/api/v1/courses/{id}/modules", course), "{\"title\":\"\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.fieldErrors[0].message").value("Module title is required"));
    }

    // ---- who can do what -----------------------------------------------------------------

    @Test
    void aLearnerCanReadTheOutlineButNotChangeIt() throws Exception {
        UUID module = addModule(course, "M");
        addLesson(module, "A", true);
        givenEnrolment(course, LEARNER, "CONFIRMED");

        as(LEARNER, "LEARNER", get("/api/v1/courses/{id}/modules", course))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].lessons[0].title").value("A"));
        sendAs(LEARNER, "LEARNER", post("/api/v1/courses/{id}/modules", course), "{\"title\":\"X\"}")
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        as(LEARNER, "LEARNER", delete("/api/v1/modules/{id}", module)).andExpect(status().isForbidden());
    }

    @Test
    void aLearnerWithACompletedEnrolmentCanStillReview() throws Exception {
        givenEnrolment(course, LEARNER, "COMPLETED");
        as(LEARNER, "LEARNER", get("/api/v1/courses/{id}/modules", course)).andExpect(status().isOk());
    }

    @Test
    void aLearnerWhoIsNotEnrolledCannotReadTheOutline() throws Exception {
        UUID lesson = addLesson(addModule(course, "M"), "A", true);
        givenEnrolment(course, LEARNER, "PENDING");

        as(LEARNER, "LEARNER", get("/api/v1/courses/{id}/modules", course))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ACTIVE_ENROLLMENT_REQUIRED"))
            .andExpect(jsonPath("$.message").value("An active course enrollment is required"));
        as(LEARNER, "LEARNER", get("/api/v1/lessons/{id}", lesson)).andExpect(status().isForbidden());
    }

    @Test
    void enrolmentInOneCourseDoesNotOpenAnother() throws Exception {
        UUID other = givenCourse("PUBLISHED", TRAINER);
        givenEnrolment(other, LEARNER, "CONFIRMED");
        as(LEARNER, "LEARNER", get("/api/v1/courses/{id}/modules", course)).andExpect(status().isForbidden());
    }

    @Test
    void trainersAndAdminsReadAnyOutlineWithoutAnEnrolment() throws Exception {
        addModule(course, "M");
        as(OTHER_TRAINER, "TRAINER", get("/api/v1/courses/{id}/modules", course))
            .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
        as(ADMIN, "ADMIN", get("/api/v1/courses/{id}/modules", course))
            .andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
    }

    @Test
    void anAdminCanEditContent() throws Exception {
        sendAs(ADMIN, "ADMIN", post("/api/v1/courses/{id}/modules", course), "{\"title\":\"By admin\"}")
            .andExpect(status().isCreated());
    }

    @Test
    void aTrainerCanEditTheirOwnCourse() throws Exception {
        addLesson(addModule(course, "Mine"), "L", true);
        outline().andExpect(jsonPath("$[0].lessons", hasSize(1)));
    }

    @Test
    void anotherTrainerCannotChangeACourseTheyDoNotOwn() throws Exception {
        UUID module = addModule(course, "Basics");
        UUID lesson = addLesson(module, "Variables", true);
        String lessonBody = lessonJson("X", "VIDEO", "https://example.com/x", true);

        for (ResultActions attempt : new ResultActions[] {
            sendAs(OTHER_TRAINER, "TRAINER", post("/api/v1/courses/{id}/modules", course), "{\"title\":\"Mine now\"}"),
            sendAs(OTHER_TRAINER, "TRAINER", put("/api/v1/courses/{id}/modules/order", course), ids(module)),
            sendAs(OTHER_TRAINER, "TRAINER", put("/api/v1/modules/{id}", module), "{\"title\":\"Renamed\"}"),
            as(OTHER_TRAINER, "TRAINER", delete("/api/v1/modules/{id}", module)),
            sendAs(OTHER_TRAINER, "TRAINER", post("/api/v1/modules/{id}/lessons", module), lessonBody),
            sendAs(OTHER_TRAINER, "TRAINER", put("/api/v1/modules/{id}/lessons/order", module), ids(lesson)),
            sendAs(OTHER_TRAINER, "TRAINER", put("/api/v1/lessons/{id}", lesson), lessonBody),
            as(OTHER_TRAINER, "TRAINER", delete("/api/v1/lessons/{id}", lesson)),
        }) {
            attempt.andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("NOT_COURSE_OWNER"))
                .andExpect(jsonPath("$.message").value("You can only edit the content of your own courses"));
        }

        // Nothing changed.
        outline().andExpect(jsonPath("$[*].title", contains("Basics")))
            .andExpect(jsonPath("$[0].lessons[*].title", contains("Variables")));
    }

    @Test
    void unknownCourseIsHiddenFromTrainersButNotFoundForAdmins() throws Exception {
        UUID unknown = UUID.randomUUID();
        send(post("/api/v1/courses/{id}/modules", unknown), "{\"title\":\"X\"}")
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("NOT_COURSE_OWNER"));
        sendAs(ADMIN, "ADMIN", post("/api/v1/courses/{id}/modules", unknown), "{\"title\":\"X\"}")
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("COURSE_NOT_FOUND"));
        as(ADMIN, "ADMIN", get("/api/v1/courses/{id}/modules", unknown)).andExpect(status().isNotFound());
    }

    @Test
    void courseWithoutKnownOwnerCannotBeEditedByTrainers() throws Exception {
        UUID unowned = givenCourse("PUBLISHED", null);
        send(post("/api/v1/courses/{id}/modules", unowned), "{\"title\":\"X\"}").andExpect(status().isForbidden());
    }

    @Test
    void draftCoursesCanBeEditedAndArchivedOnesCannot() throws Exception {
        UUID draft = givenCourse("DRAFT", TRAINER);
        addModule(draft, "Early");

        UUID module = addModule(course, "M");
        jdbc.update("UPDATE course_ref SET status = 'ARCHIVED' WHERE course_id = ?", course);
        send(put("/api/v1/modules/{id}", module), "{\"title\":\"Late\"}")
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("COURSE_ARCHIVED"));
        outline().andExpect(status().isOk()).andExpect(jsonPath("$[0].title").value("M"));
    }

    @Test
    void tokenWithoutRolesCannotRead() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/modules", course).with(as(LEARNER)))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    void unknownLessonIs404() throws Exception {
        as(TRAINER, "TRAINER", get("/api/v1/lessons/{id}", UUID.randomUUID()))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("LESSON_NOT_FOUND"));
    }

    @Test
    void malformedIdIs400() throws Exception {
        as(TRAINER, "TRAINER", get("/api/v1/courses/not-a-uuid/modules")).andExpect(status().isBadRequest());
    }

    @Test
    void tokenWithNonUuidSubjectIs401() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/modules", course)
                .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors
                    .jwt().jwt(j -> j.subject("not-a-uuid"))
                    .authorities(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_ADMIN"))))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }
}
