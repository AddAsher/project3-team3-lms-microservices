let counter = 0;

/**
 * An id for a module or lesson the trainer added but hasn't saved yet. It can't clash with a real
 * id (those are UUIDs); saving replaces it with the id the backend gives.
 */
export const temporaryId = (): string => {
  counter += 1;
  return `new-${counter}`;
};
