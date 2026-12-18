import { useEffect, useState } from 'react';
import { courseCategories } from '../../mocks/courseCategories';
import { MOCK_COURSE } from '../../services/env';
import { liveCourseService } from '../../services/liveCourseService';

export function useCourseCategories() {
  const [categories, setCategories] = useState<string[]>(MOCK_COURSE ? courseCategories : []);
  const [categoriesFailed, setCategoriesFailed] = useState(false);

  useEffect(() => {
    if (MOCK_COURSE) return;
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
