
export type LessonType = 'VIDEO' | 'ARTICLE' | 'PDF' | 'LINK';
export type ProgressStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export type Lesson = {
    id: number;
    moduleId: number;
    title: string;
    lessonType: LessonType;
    description?: string;
    resourceUrl: string;
    durationMinutes?: number;
    position: number;
    required: boolean;
}

export type CourseModule = {
    id: number;
    courseId: number;
    title: string;
    description?:string;
    position: number;
    lessons: Lesson [];
}

export type LessonProgress = {
    lessonId: number;
    learnerId : number;
    status : ProgressStatus;
    completedAt: string | null;
}


// What the trainer types into the lesson form. Everything is text, because that's what boxes give you.
export type LessonFormValues = {
    title: string;
    lessonType: LessonType;
    resourceUrl: string;
    durationMinutes: string;
    description: string;
    required: boolean;
}

// A new lesson before it is saved: no id, module or position yet.
export type LessonDraft = Omit<Lesson, 'id' | 'moduleId' | 'position'>;
