package com.syskan.lms.content.domain;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Ordering rule for modules and lessons (FR-009, as in P2): positions are always 1..n with no gaps.
 * A reorder lists every item's id in the new order.
 */
public final class Ordering {

    private Ordering() {
    }

    /** Position for an item appended after {@code siblingCount} existing siblings. */
    public static int nextPosition(long siblingCount) {
        return Math.toIntExact(siblingCount + 1);
    }

    /**
     * Puts {@code items} in the order of {@code orderedIds} and renumbers them 1..n.
     *
     * @throws IllegalArgumentException unless the ids are exactly the items' ids, each once
     *     (no missing, extra or repeated ids)
     */
    public static <T extends Positioned> List<T> arrange(List<T> items, List<UUID> orderedIds) {
        Map<UUID, T> byId = items.stream().collect(Collectors.toMap(Positioned::getId, Function.identity()));
        if (orderedIds.size() != byId.size() || !byId.keySet().equals(new HashSet<>(orderedIds))) {
            throw new IllegalArgumentException("ids must list every item exactly once");
        }
        List<T> ordered = orderedIds.stream().map(byId::get).toList();
        renumber(ordered);
        return ordered;
    }

    /** Sets positions 1..n in list order, closing any gaps. */
    public static void renumber(List<? extends Positioned> items) {
        for (int i = 0; i < items.size(); i++) {
            items.get(i).setPosition(i + 1);
        }
    }
}
