// Moves one item up or down a list, then renumbers every position as 1, 2, 3…
// Works for lessons and modules, because both have a position.
export const moveItem = <T extends { position: number }>(
  items: T[],
  index: number,
  direction: 'up' | 'down',
): T[] => {
  const sorted = [...items].sort((a, b) => a.position - b.position);
  const target = direction === 'up' ? index - 1 : index + 1;

  // Only swap when both spots exist (the top can't go up, the bottom can't go down).
  if (index >= 0 && index < sorted.length && target >= 0 && target < sorted.length) {
    [sorted[index], sorted[target]] = [sorted[target], sorted[index]];
  }

  return sorted.map((item, i) => ({ ...item, position: i + 1 }));
};
