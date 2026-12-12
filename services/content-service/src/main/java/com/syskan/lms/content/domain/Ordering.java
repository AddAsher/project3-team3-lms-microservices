package com.syskan.lms.content.domain;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Ordering rule for modules and lessons (FR-009): positions are 1..n with no gaps. Moving one
 * item to a new position shifts the others.
 */
public final class Ordering {

    private Ordering() {
    }

    /** Position for an item appended after {@code siblingCount} existing siblings. */
    public static int nextPosition(long siblingCount) {
        return Math.toIntExact(siblingCount + 1);
    }

    /**
     * Moves the item with {@code id} to {@code newPosition} and renumbers all siblings 1..n.
     *
     * @param siblings every sibling, including the item, in current position order
     * @throws IllegalArgumentException if the item is not among the siblings or the position is
     *     outside 1..n
     */
    public static <T extends Positioned> void moveTo(List<T> siblings, UUID id, int newPosition) {
        if (newPosition < 1 || newPosition > siblings.size()) {
            throw new IllegalArgumentException("position must be between 1 and " + siblings.size());
        }
        T item = siblings.stream()
                .filter(s -> s.getId().equals(id))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("item is not among the siblings"));
        List<T> reordered = new ArrayList<>(siblings);
        reordered.remove(item);
        reordered.add(newPosition - 1, item);
        for (int i = 0; i < reordered.size(); i++) {
            reordered.get(i).setPosition(i + 1);
        }
    }
}
