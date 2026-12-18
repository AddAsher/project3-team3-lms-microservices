import { useEffect, useState } from 'react';
import { courseCategories } from '../../mocks/courseCategories';
import { USE_MOCK_API } from '../../services/env';
import { liveCourseService } from '../../services/liveCourseService';

export function useCourseCategories() {
  const [categories, setCategories] = useState<string[]>(USE_MOCK_API ? courseCategories : []);
  const [categoriesFailed, setCategoriesFailed] = useState(false);

  useEffect(() => {
    if (USE_MOCK_API) return;
    let active = true;
    void liveCourseService.categories().then(
      (result) => {
        if (active) setCategories(result);
      },
      () => {
        if (active) setCategoriesFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return { categories, categoriesFailed };
}
