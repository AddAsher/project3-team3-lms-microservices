import { moveItem } from './moveItem';

const songs = [
  { name: 'A', position: 1 },
  { name: 'B', position: 2 },
  { name: 'C', position: 3 },
];
const names = (items: { name: string }[]) => items.map((item) => item.name);

describe('moveItem', () => {
  test('moves an item up', () => {
    expect(names(moveItem(songs, 1, 'up'))).toEqual(['B', 'A', 'C']);
  });

  test('moves an item down', () => {
    expect(names(moveItem(songs, 1, 'down'))).toEqual(['A', 'C', 'B']);
  });

  test('renumbers positions as 1, 2, 3', () => {
    expect(moveItem(songs, 2, 'up').map((item) => item.position)).toEqual([1, 2, 3]);
  });

  test('leaves the list alone when the top item moves up or the bottom moves down', () => {
    expect(names(moveItem(songs, 0, 'up'))).toEqual(['A', 'B', 'C']);
    expect(names(moveItem(songs, 2, 'down'))).toEqual(['A', 'B', 'C']);
  });

  test('sorts by position first, even when given out of order', () => {
    const shuffled = [songs[2], songs[0], songs[1]];
    expect(names(moveItem(shuffled, 0, 'down'))).toEqual(['B', 'A', 'C']);
  });

  test('does not change the original list', () => {
    moveItem(songs, 1, 'up');
    expect(names(songs)).toEqual(['A', 'B', 'C']);
    expect(songs[0].position).toBe(1);
  });
});
