import { useEffect, useState } from 'react';
import { identityService } from '../../services/identityService';
import type { User } from '../../types/auth';

export function useActiveTrainers(adminId: string | undefined) {
  const [trainers, setTrainers] = useState<User[]>([]);
  const [trainerDirectoryStatus, setTrainerDirectoryStatus] = useState('loading');

  useEffect(() => {
    if (adminId === undefined) return;
    let cancelled = false;

    async function loadTrainers() {
      try {
        const activeTrainers: User[] = [];
        let page = 0;
        let totalPages = 1;
        while (page < totalPages) {
          const result = await identityService.listUsers({
            page,
            size: 50,
            role: 'TRAINER',
            status: 'ACTIVE',
          });
          if (cancelled) return;
          activeTrainers.push(...result.content);
          totalPages = result.totalPages;
          page += 1;
        }
        setTrainers(activeTrainers);
        setTrainerDirectoryStatus('ready');
      } catch {
        if (!cancelled) setTrainerDirectoryStatus('error');
      }
    }

    void loadTrainers();
    return () => {
      cancelled = true;
    };
  }, [adminId]);

  return { trainers, trainerDirectoryStatus };
}
