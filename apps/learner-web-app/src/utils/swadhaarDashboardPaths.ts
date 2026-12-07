import { SWADHAAR_DONE_PERCENT } from '@learner/utils/API/SwadhaarService';
import { FALLBACK_PATH_NAME } from '@learner/utils/swadhaarLearningPaths';

/** A course of a team member, as the dashboard holds it (CourseStats) */
export interface DashboardCourse {
  id: string;
  name: string;
  status: 'completed' | 'in-progress' | 'locked';
  completionPercentage?: number;
  ordering?: number;
  pathwayId?: string;
  pathwayName?: string;
  pathwayStep?: number;
  [key: string]: any;
}

/** A team member (Trainer) with their courses */
export interface DashboardLearner {
  id: string;
  progress: number | null;
  progressUnavailable?: boolean;
  currentLevel?: string;
  courses?: DashboardCourse[];
  [key: string]: any;
}

/** One line of the reviewer's dashboard: a learning path, or a course assigned on its own (shown by its name) */
export interface DashboardEntry {
  id: string;
  name: string;
  kind: 'path' | 'course';
  /** The entry's courses in the admin's order (path steps), or the single course */
  courses: DashboardCourse[];
  learnerCount: number;
  /** Learners who finished every course of the entry */
  completedLearners: number;
  /** Average progress of the learners in the entry */
  averageProgress: number;
}

const MAX = Number.MAX_SAFE_INTEGER;

/** A learner's courses of an entry, in the path's order */
const byStep = (a: DashboardCourse, b: DashboardCourse) =>
  (a.pathwayStep ?? MAX) - (b.pathwayStep ?? MAX) || (a.ordering ?? MAX) - (b.ordering ?? MAX);

const entryKeyOf = (course: DashboardCourse) => (course.pathwayId ? `path:${course.pathwayId}` : `course:${course.id}`);

/**
 * What a learner's progress is in an entry: only the entry's courses count, so a learner in two paths is judged
 * per path. The current level is the course in progress, else the next one to start.
 */
export const scopeLearnerToEntry = <T extends DashboardLearner>(learner: T, entry: DashboardEntry): T => {
  const ids = new Set(entry.courses.map((c) => c.id));
  const courses = (learner.courses || []).filter((c) => ids.has(c.id)).sort(byStep);
  if (learner.progressUnavailable || courses.some((c) => c.completionPercentage === undefined)) {
    return { ...learner, courses, progress: null, progressUnavailable: true, currentLevel: '—' };
  }
  const progress =
    courses.length > 0
      ? Math.floor(courses.reduce((sum, c) => sum + (c.completionPercentage || 0), 0) / courses.length)
      : null;
  const current = courses.find((c) => c.status === 'in-progress') || courses.find((c) => c.status === 'locked');
  return {
    ...learner,
    courses,
    progress,
    progressUnavailable: false,
    currentLevel: current?.name || (courses.length > 0 ? 'Completed All' : '-'),
  };
};

/** True when the learner finished every course they have in the entry (70% each) */
export const learnerCompleted = (learner: DashboardLearner): boolean =>
  !!learner.courses &&
  learner.courses.length > 0 &&
  learner.courses.every((c) => (c.completionPercentage ?? 0) >= SWADHAAR_DONE_PERCENT);

/**
 * The reviewer's dashboard entries: one per learning path the team's learners are in, and one per course assigned
 * on its own (listed by the course name). The paths come first, in the order they first appear, then the courses.
 */
export const buildDashboardEntries = <T extends DashboardLearner>(learners: T[]): DashboardEntry[] => {
  const byKey = new Map<string, { entry: DashboardEntry; courses: Map<string, DashboardCourse> }>();
  learners.forEach((learner) =>
    (learner.courses || []).forEach((course) => {
      const key = entryKeyOf(course);
      let slot = byKey.get(key);
      if (!slot) {
        slot = {
          entry: {
            id: key,
            name: course.pathwayId ? course.pathwayName || FALLBACK_PATH_NAME : course.name,
            kind: course.pathwayId ? 'path' : 'course',
            courses: [],
            learnerCount: 0,
            completedLearners: 0,
            averageProgress: 0,
          },
          courses: new Map(),
        };
        byKey.set(key, slot);
      }
      // A name saved on any of the path's courses is used (courses saved earlier may not have one)
      if (course.pathwayName && slot.entry.name === FALLBACK_PATH_NAME) slot.entry.name = course.pathwayName;
      if (!slot.courses.has(course.id)) slot.courses.set(course.id, course);
    })
  );

  const entries = Array.from(byKey.values()).map(({ entry, courses }) => {
    entry.courses = Array.from(courses.values()).sort(byStep);
    const scoped = learners
      .map((l) => scopeLearnerToEntry(l, entry))
      .filter((l) => (l.courses || []).length > 0);
    entry.learnerCount = scoped.length;
    entry.completedLearners = scoped.filter(learnerCompleted).length;
    const known = scoped.filter((l) => l.progress !== null);
    entry.averageProgress = known.length
      ? Math.round(known.reduce((sum, l) => sum + (l.progress || 0), 0) / known.length)
      : 0;
    return entry;
  });
  // Paths first, then single courses
  return [...entries.filter((e) => e.kind === 'path'), ...entries.filter((e) => e.kind === 'course')];
};

/** The learners of an entry, each judged by the entry's courses only */
export const learnersOfEntry = <T extends DashboardLearner>(learners: T[], entry: DashboardEntry): T[] =>
  learners.map((l) => scopeLearnerToEntry(l, entry)).filter((l) => (l.courses || []).length > 0);
