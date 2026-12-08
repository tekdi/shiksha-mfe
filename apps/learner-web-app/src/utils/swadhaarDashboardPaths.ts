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
  /** The groups the course was assigned to */
  cohortIds?: string[];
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

/** A group the Reviewer reviews (ReviewedGroup) */
export interface DashboardGroup {
  cohortId: string;
  name: string;
  learnerIds: string[];
  /** Path courses of a group none of whose learners is enrolled in one yet (raw LMS courses) */
  extraCourses?: any[];
}

/** One line of the reviewer's dashboard: a learning path of one group the Reviewer reviews */
export interface DashboardEntry {
  /** `${groupId}:${pathId}` */
  id: string;
  /** The learning path's name */
  name: string;
  kind: 'path';
  groupId: string;
  groupName: string;
  /** The group's learners (ids), also those not enrolled in the path's courses yet */
  learnerIds: string[];
  /** The path's courses in the admin's order (path steps) */
  courses: DashboardCourse[];
  learnerCount: number;
  /** Learners who finished every course of the path */
  completedLearners: number;
  /** Average progress of the group's learners in the path */
  averageProgress: number;
}

const MAX = Number.MAX_SAFE_INTEGER;

/** A learner's courses of an entry, in the path's order */
const byStep = (a: DashboardCourse, b: DashboardCourse) =>
  (a.pathwayStep ?? MAX) - (b.pathwayStep ?? MAX) || (a.ordering ?? MAX) - (b.ordering ?? MAX);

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

/** A raw LMS course (course search) as a dashboard course, for a group that has no enrolled learner yet */
const courseFromLms = (c: any): DashboardCourse => ({
  id: c.courseId || c.identifier,
  name: c.title || c.name || 'Course',
  status: 'locked',
  ordering: c.ordering,
  pathwayId: c.params?.pathwayId,
  pathwayName: c.params?.pathwayName,
  pathwayStep: Number(c.params?.pathwayStep) || undefined,
});

/**
 * The reviewer's dashboard entries: one per learning path of each group the Reviewer reviews (a path shared by two
 * groups is listed once per group, with that group's learners). A group's path is found from the courses its
 * learners are enrolled in that were assigned to the group, else from the courses linked to the group. A group
 * with a path and no learners is still listed ("0 Learners"). Courses assigned to a learner on their own (no
 * path) are not listed: they show in that learner's own My Learning tab.
 */
export const buildDashboardEntries = <T extends DashboardLearner>(
  learners: T[] = [],
  groups: DashboardGroup[] = []
): DashboardEntry[] => {
  const byId = new Map(learners.map((l) => [l.id, l] as const));
  const entries: DashboardEntry[] = [];

  groups.forEach((group) => {
    const members = group.learnerIds.map((id) => byId.get(id)).filter(Boolean) as T[];
    // path id -> its courses (by course id) as seen in this group
    const paths = new Map<string, { name?: string; courses: Map<string, DashboardCourse> }>();
    const addCourse = (course: DashboardCourse) => {
      if (!course.pathwayId) return;
      let path = paths.get(course.pathwayId);
      if (!path) {
        path = { courses: new Map() };
        paths.set(course.pathwayId, path);
      }
      if (course.pathwayName) path.name = course.pathwayName;
      if (!path.courses.has(course.id)) path.courses.set(course.id, course);
    };
    members.forEach((l) =>
      (l.courses || []).forEach((course) => {
        const assigned = course.cohortIds || [];
        // A course saved before the groups were recorded on it has none: it counts for every group of the learner
        if (assigned.length === 0 || assigned.includes(group.cohortId)) addCourse(course);
      })
    );
    if (paths.size === 0) (group.extraCourses || []).map(courseFromLms).forEach(addCourse);

    paths.forEach((path, pathId) => {
      const entry: DashboardEntry = {
        id: `${group.cohortId}:${pathId}`,
        name: path.name || FALLBACK_PATH_NAME,
        kind: 'path',
        groupId: group.cohortId,
        groupName: group.name,
        learnerIds: group.learnerIds,
        courses: Array.from(path.courses.values()).sort(byStep),
        learnerCount: 0,
        completedLearners: 0,
        averageProgress: 0,
      };
      const scoped = learnersOfEntry(learners, entry);
      entry.learnerCount = scoped.length;
      entry.completedLearners = scoped.filter(learnerCompleted).length;
      const known = scoped.filter((l) => l.progress !== null);
      entry.averageProgress = known.length
        ? Math.round(known.reduce((sum, l) => sum + (l.progress || 0), 0) / known.length)
        : 0;
      entries.push(entry);
    });
  });
  return entries;
};

/** The group's learners for an entry, each judged by the path's courses only (also those not enrolled in it yet) */
export const learnersOfEntry = <T extends DashboardLearner>(learners: T[], entry: DashboardEntry): T[] => {
  const inGroup = new Set(entry.learnerIds);
  return learners.filter((l) => inGroup.has(l.id)).map((l) => scopeLearnerToEntry(l, entry));
};
