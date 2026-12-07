export interface Trainer {
  id: string;
  name: string;
  avatarUrl?: string;
  currentLevel: string;
  location: string;
  /** Overall percentage (average of the enrolled courses); null when it could not be loaded or there is no course */
  progress: number | null;
  /** True when the member's LMS progress could not be loaded; the screens show "—" */
  progressUnavailable?: boolean;
  courses: CourseStats[];
  designation?: string;
}

export interface CourseStats {
  id: string;
  name: string;
  status: 'completed' | 'in-progress' | 'locked';
  /** undefined when the course's tracking could not be loaded (shown as "—") */
  completionPercentage?: number;
  /** Course order in the Swadhaar LMS */
  ordering?: number;
  /** The learning path the course is in and its step there; none for a course assigned on its own */
  pathwayId?: string;
  pathwayName?: string;
  pathwayStep?: number;
  /** The groups the course was assigned to */
  cohortIds?: string[];
  /** Completed modules */
  completionCount: number;
  totalCount: number;
}

export interface CourseProgress {
  id: string;
  name: string;
  levels: LevelProgress[];
}

export interface LevelProgress {
  name: string;
  status: 'completed' | 'in-progress' | 'locked';
  modules: ModuleProgress[];
}

export interface ModuleProgress {
  id: string;
  name: string;
  status: 'completed' | 'in-progress' | 'locked';
  completionCount: number;
  totalCount: number;
  subtopics: SubtopicProgress[];
}

export interface SubtopicProgress {
  id: string;
  name: string;
  status: 'completed' | 'in-progress' | 'locked';
  completionCount: number;
  totalCount: number;
  lessons: LessonProgress[];
}

export interface LessonProgress {
  id: string;
  name: string;
  type: 'lesson' | 'quiz';
  status: 'completed' | 'in-progress' | 'locked';
}

export interface AlertFeedback {
  trainerId: string;
  actionType: 'feedback' | 'di';
  message: string;
}
