import { act, renderHook, waitFor } from '@testing-library/react';
import { identityService } from '../../services/identityService';
import { demoUser } from '../../test-utils/session';
import { useActiveTrainers } from './useActiveTrainers';

test.each([true, false])(
  'ignores a stale trainer directory request (success %s)',
  async (success) => {
    type Directory = Awaited<ReturnType<typeof identityService.listUsers>>;
    let resolve!: (directory: Directory) => void;
    let reject!: (error: Error) => void;
    const stale = new Promise<Directory>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const trainer = demoUser('TRAINER');
    const directory = { content: [trainer], page: 0, size: 50, totalElements: 1, totalPages: 1 };
    const list = jest
      .spyOn(identityService, 'listUsers')
      .mockReturnValueOnce(stale)
      .mockResolvedValueOnce(directory);
    try {
      const hook = renderHook(({ id }) => useActiveTrainers(id), {
        initialProps: { id: 'previous' },
      });
      hook.rerender({ id: 'current' });
      await waitFor(() => expect(hook.result.current.trainers).toEqual([trainer]));
      await act(async () => {
        if (success) resolve({ ...directory, content: [] });
        else reject(new Error('Old request failed'));
      });
      expect(hook.result.current).toEqual({ trainers: [trainer], trainerDirectoryStatus: 'ready' });
    } finally {
      list.mockRestore();
    }
  },
);
