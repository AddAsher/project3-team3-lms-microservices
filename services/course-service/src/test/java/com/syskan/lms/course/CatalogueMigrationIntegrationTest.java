package com.syskan.lms.course;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.syskan.lms.course.support.AbstractIntegrationTest;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

class CatalogueMigrationIntegrationTest extends AbstractIntegrationTest {
    @Autowired private DataSource dataSource;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void upgradesLegacyLevelsAndKeepsSeedDataSeparateFromSchemaMigrations() {
        Flyway.configure().dataSource(dataSource).schemas("catalogue_upgrade")
                .locations("classpath:db/migration").target("4").load().migrate();
        jdbc.update("""
                INSERT INTO catalogue_upgrade.courses (id, trainer_id, title, description, level, status)
                VALUES (gen_random_uuid(), gen_random_uuid(), 'Legacy course', '', 'TEST', 'PUBLISHED'),
                       (gen_random_uuid(), gen_random_uuid(), 'Legacy normalized', '', ' advanced ', 'DRAFT')
                """);
        Flyway.configure().dataSource(dataSource).schemas("catalogue_upgrade")
                .locations("classpath:db/migration").load().migrate();

        assertThat(jdbc.queryForList("SELECT level FROM catalogue_upgrade.courses ORDER BY title", String.class))
                .containsExactly("BEGINNER", "ADVANCED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalogue_upgrade.categories", Integer.class)).isZero();
        assertThatThrownBy(() -> jdbc.update("UPDATE catalogue_upgrade.courses SET level = 'TEST'"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void devSeedCreatesPublishedCoursesForSeedTrainersAndQueuesTheirEvents() {
        var flyway = Flyway.configure().dataSource(dataSource).schemas("catalogue_seed")
                .locations("classpath:db/migration", "classpath:db/seed/dev").load();
        flyway.migrate();
        flyway.migrate();

        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalogue_seed.categories", Integer.class)).isEqualTo(6);
        assertThat(jdbc.queryForList("""
                SELECT lpad(right(id::text, 2), 2, '0') || ':' || right(trainer_id::text, 2) || ':' || title
                FROM catalogue_seed.courses
                WHERE status = 'PUBLISHED' AND category_id IS NOT NULL AND published_at IS NOT NULL
                  AND id::text LIKE '00000000-0000-4000-8100-%'
                ORDER BY id
                """, String.class)).containsExactly(
                "01:03:Java Fundamentals",
                "02:04:React Development",
                "03:05:Database Essentials",
                "04:06:Python for Data Analysis",
                "05:07:Cloud Foundations",
                "06:07:Cybersecurity Basics",
                "07:04:TypeScript Essentials",
                "08:05:SQL Query Workshop",
                "09:06:Responsive Web Design",
                "10:06:Object-Oriented Python",
                "11:07:Introduction to Machine Learning");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM catalogue_seed.courses
                WHERE id = '00000000-0000-4000-8100-000000000012'
                  AND trainer_id = '00000000-0000-4000-8000-000000000003'
                  AND title = 'Advanced Spring Boot' AND status = 'DRAFT' AND published_at IS NULL
                """, Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM catalogue_seed.outbox
                WHERE event_type = 'CoursePublished' AND published_at IS NULL
                """, Integer.class)).isEqualTo(11);
    }
}
