package com.syskan.lms.content.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class OrderingTest {

    static final UUID COURSE = UUID.randomUUID();

    static List<CourseModule> modules(String... titles) {
        List<CourseModule> list = new ArrayList<>();
        for (int i = 0; i < titles.length; i++) {
            list.add(new CourseModule(COURSE, i + 1, titles[i], null, null));
        }
        return list;
    }

    @Test
    void nextPositionAppends() {
        assertThat(Ordering.nextPosition(0)).isEqualTo(1);
        assertThat(Ordering.nextPosition(4)).isEqualTo(5);
    }

    @Test
    void arrangeFollowsTheIdsAndRenumbers() {
        List<CourseModule> m = modules("A", "B", "C");
        List<CourseModule> ordered = Ordering.arrange(m, List.of(m.get(2).getId(), m.get(0).getId(), m.get(1).getId()));
        assertThat(ordered).extracting(CourseModule::getTitle).containsExactly("C", "A", "B");
        assertThat(ordered).extracting(CourseModule::getPosition).containsExactly(1, 2, 3);
    }

    @Test
    void arrangeRejectsMissingRepeatedOrForeignIds() {
        List<CourseModule> m = modules("A", "B");
        UUID a = m.get(0).getId();
        UUID b = m.get(1).getId();
        assertThatThrownBy(() -> Ordering.arrange(m, List.of(a))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Ordering.arrange(m, List.of(a, a))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Ordering.arrange(m, List.of(a, UUID.randomUUID())))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(m).extracting(CourseModule::getPosition).containsExactly(1, 2);
        assertThat(Ordering.arrange(m, List.of(b, a))).extracting(CourseModule::getTitle).containsExactly("B", "A");
    }

    @Test
    void renumberClosesGaps() {
        List<CourseModule> m = modules("A", "B", "C");
        m.get(1).setPosition(7);
        m.get(2).setPosition(9);
        Ordering.renumber(m);
        assertThat(m).extracting(CourseModule::getPosition).containsExactly(1, 2, 3);
    }
}
