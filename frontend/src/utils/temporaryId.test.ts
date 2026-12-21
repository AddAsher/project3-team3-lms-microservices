import { temporaryId } from './temporaryId';

describe('temporaryId', () => {
  test('gives a new id each time, which can never be a backend UUID', () => {
    const first = temporaryId();
    const second = temporaryId();
    expect(first).toMatch(/^new-\d+$/);
    expect(second).toMatch(/^new-\d+$/);
    expect(second).not.toBe(first);
  });
});
