package com.syskan.lms.content;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.content.application.CourseAccess;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

/**
 * The demo content in db/seed/dev/R__seed_content.sql (P3-ENV-001): it loads, it can be loaded again
 * without changing anything (Flyway re-runs it whenever the file changes), and the demo accounts see
 * what the README promises.
 */
class SeedDataIntegrationTest extends ContentIntegrationTest {

    static final String SEED = "db/seed/dev/R__seed_content.sql";

    static final UUID TRAINER1 = user(3);
    static final UUID TRAINER2 = user(4);
    static final UUID LEARNER1 = user(8);
    static final UUID LEARNER4 = user(11);

    static final UUID JAVA = course(1);
    static final UUID DATABASE = course(3);
    static final UUID SPRING_DRAFT = course(12);

    @Autowired
    DataSource dataSource;

    static UUID user(int n) {
        return UUID.fromString("00000000-0000-4000-8000-0000000000%02d".formatted(n));
    }

    static UUID course(int n) {
        return UUID.fromString("00000000-0000-4000-8100-0000000000%02d".formatted(n));
    }

    void loadSeed() {
        new ResourceDatabasePopulator(new ClassPathResource(SEED)).execute(dataSource);
    }

    Map<String, Object> counts() {
        return jdbc.queryForMap("""
                SELECT (SELECT count(*) FROM course_ref) AS courses,
                       (SELECT count(*) FROM course_module) AS modules,
                       (SELECT count(*) FROM lesson) AS lessons,
                       (SELECT count(*) FROM lesson WHERE required) AS required_lessons,
                       (SELECT count(*) FROM course_enrolment) AS enrolments,
                       (SELECT count(*) FROM lesson_progress) AS progress""");
    }

    @BeforeEach
    void seed() {
        loadSeed();
    }

    @Test
    void theSeedLoadsTheDemoContent() {
        assertThat(counts()).containsEntry("courses", 12L).containsEntry("modules", 36L).containsEntry("lessons", 72L)
                .containsEntry("required_lessons", 48L).containsEntry("enrolments", 8L).containsEntry("progress", 12L);
        assertThat(jdbc.queryForList("SELECT status FROM course_ref WHERE course_id = ?", String.class, SPRING_DRAFT))
                .containsExactly("DRAFT");
    }

    @Test
    void loadingItAgainChangesNothing() {
        Map<String, Object> before = counts();
        loadSeed();
        assertThat(counts()).isEqualTo(before);
    }

    @Test
    void itLeavesUsersChangesAlone() {
        UUID lesson = UUID.fromString("00000000-0000-4000-8300-000000010101");
        jdbc.update("UPDATE lesson SET title = 'Renamed by trainer1' WHERE id = ?", lesson);
        jdbc.update("UPDATE course_module SET is_active = FALSE WHERE course_id = ? AND position = 3", JAVA);
        jdbc.update("UPDATE course_enrolment SET status = 'COMPLETED' WHERE course_id = ? AND learner_id = ?", JAVA,
                LEARNER1);
        UUID replacement = givenModule(JAVA, 3);

        loadSeed();

        assertThat(jdbc.queryForObject("SELECT title FROM lesson WHERE id = ?", String.class, lesson))
                .isEqualTo("Renamed by trainer1");
        assertThat(jdbc.queryForList("SELECT id FROM course_module WHERE course_id = ? AND position = 3 AND is_active",
                UUID.class, JAVA)).containsExactly(replacement);
        assertThat(jdbc.queryForObject("SELECT status FROM course_enrolment WHERE course_id = ? AND learner_id = ?",
                String.class, JAVA, LEARNER1)).isEqualTo("COMPLETED");
    }

    @Test
    void enrolledLearner1ReadsJavaFundamentalsInOrder() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/modules", JAVA).with(as(LEARNER1, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].title").value("Java basics"))
                .andExpect(jsonPath("$[0].lessons.length()").value(2))
                .andExpect(jsonPath("$[0].lessons[0].lessonType").value("VIDEO"))
                .andExpect(jsonPath("$[2].title").value("Testing the tracker"));
    }

    @Test
    void learner1HasFinishedDatabaseEssentialsAndIsPartWayThroughJava() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/progress", DATABASE).with(as(LEARNER1, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.completionPercent").value(100))
                .andExpect(jsonPath("$.courseCompleted").value(true));
        mockMvc.perform(get("/api/v1/courses/{id}/progress", JAVA).with(as(LEARNER1, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.completionPercent").value(50))
                .andExpect(jsonPath("$.courseCompleted").value(false));
    }

    @Test
    void learner4sPendingEnrolmentGivesNoAccess() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/modules", JAVA).with(as(LEARNER4, "LEARNER")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(CourseAccess.ENROLMENT_CODE));
    }

    @Test
    void trainer1CanAuthorTheDraftCourseButTrainer2Cannot() throws Exception {
        mockMvc.perform(post("/api/v1/courses/{id}/modules", SPRING_DRAFT).with(as(TRAINER1, "TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Security\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.position").value(4));
        mockMvc.perform(post("/api/v1/courses/{id}/modules", JAVA).with(as(TRAINER2, "TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Not mine\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void everyLessonHasTextForAiDrafting() {
        List<Map<String, Object>> missing = jdbc.queryForList(
                "SELECT id FROM lesson WHERE body_text IS NULL OR length(body_text) < 80");
        assertThat(missing).isEmpty();
    }
}
