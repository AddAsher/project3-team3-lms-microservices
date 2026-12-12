package com.syskan.lms.content.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class OrderingTest {

    static final UUID COURSE = UUID.randomUUID();

    static List<CourseModule> modules(String... titles) {
        java.util.ArrayList<CourseModule> list = new java.util.ArrayList<>();
        for (int i = 0; i < titles.length; i++) {
            list.add(new CourseModule(COURSE, i + 1, titles[i], null));
        }
        return list;
    }

    static List<String> byPosition(List<CourseModule> modules) {
        return modules.stream()
                .sorted(java.util.Comparator.comparingInt(CourseModule::getPosition))
                .map(CourseModule::getTitle)
                .toList();
    }

    @Test
    void nextPositionAppends() {
        assertThat(Ordering.nextPosition(0)).isEqualTo(1);
        assertThat(Ordering.nextPosition(4)).isEqualTo(5);
    }

    @Test
    void moveDown() {
        List<CourseModule> m = modules("A", "B", "C", "D");
        Ordering.moveTo(m, m.get(0).getId(), 3);
        assertThat(byPosition(m)).containsExactly("B", "C", "A", "D");
    }

    @Test
    void moveUp() {
        List<CourseModule> m = modules("A", "B", "C", "D");
        Ordering.moveTo(m, m.get(3).getId(), 2);
        assertThat(byPosition(m)).containsExactly("A", "D", "B", "C");
    }

    @Test
    void moveToSamePositionChangesNothing() {
        List<CourseModule> m = modules("A", "B");
        Ordering.moveTo(m, m.get(1).getId(), 2);
        assertThat(byPosition(m)).containsExactly("A", "B");
    }

    @Test
    void positionsStayContiguousAfterGaps() {
        List<CourseModule> m = modules("A", "B", "C");
        m.get(2).setPosition(9);
        Ordering.moveTo(m, m.get(0).getId(), 1);
        assertThat(m).extracting(CourseModule::getPosition).containsExactly(1, 2, 3);
    }

    @Test
    void rejectsPositionOutsideRange() {
        List<CourseModule> m = modules("A", "B");
        assertThatThrownBy(() -> Ordering.moveTo(m, m.get(0).getId(), 0))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("between 1 and 2");
        assertThatThrownBy(() -> Ordering.moveTo(m, m.get(0).getId(), 3))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void rejectsUnknownItem() {
        List<CourseModule> m = modules("A");
        assertThatThrownBy(() -> Ordering.moveTo(m, UUID.randomUUID(), 1))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("not among");
    }
}
