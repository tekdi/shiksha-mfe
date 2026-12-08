import { SWADHAAR_DONE_PERCENT } from '@learner/utils/API/SwadhaarService';

/** A course card of the learner home, with the learning path it belongs to (none when assigned on its own) */
export interface PathLevel {
  id: string;
  completionPercentage: number;
  pathwayId?: string;
  pathwayName?: string;
  /** Assigned to the learner personally, not through a group they learn in */
  individuallyAssigned?: boolean;
  [key: string]: any;
}

export interface LearningPathGroup<T extends PathLevel = PathLevel> {
  id: string;
  name: string;
  /** The path's courses in the order the admin set (the order the levels arrive in) */
  levels: T[];
  completedCourses: number;
  totalCourses: number;
  /** Average progress of the path's courses */
  completionPercentage: number;
}

export interface GroupedLevels<T extends PathLevel = PathLevel> {
  paths: LearningPathGroup<T>[];
  /** Courses assigned on their own, outside any path */
  individual: T[];
}

/** Shown when a course carries a path id but no name (it was saved before the path name was stored) */
export const FALLBACK_PATH_NAME = 'Learning path';

/**
 * Splits the learner's courses into one entry per learning path and the courses assigned on their own.
 * The courses arrive sorted by path and step (sortByLearningPath), so each path keeps the admin's sequence
 * and the paths keep the order they first appear in.
 */
export const groupLevelsByPath = <T extends PathLevel>(levels: T[]): GroupedLevels<T> => {
  const byPath = new Map<string, LearningPathGroup<T>>();
  const individual: T[] = [];
  levels.forEach((level) => {
    // A course with no path, or one the admin assigned to this learner personally, is an individual course
    if (!level.pathwayId || level.individuallyAssigned) {
      individual.push(level);
      return;
    }
    let group = byPath.get(level.pathwayId);
    if (!group) {
      group = {
        id: level.pathwayId,
        name: level.pathwayName || FALLBACK_PATH_NAME,
        levels: [],
        completedCourses: 0,
        totalCourses: 0,
        completionPercentage: 0,
      };
      byPath.set(level.pathwayId, group);
    }
    // A name saved on any of the path's courses is used (courses saved earlier may not have one)
    if (group.name === FALLBACK_PATH_NAME && level.pathwayName) group.name = level.pathwayName;
    group.levels.push(level);
  });
  const paths = Array.from(byPath.values()).map((group) => ({
    ...group,
    totalCourses: group.levels.length,
    completedCourses: group.levels.filter((l) => l.completionPercentage >= SWADHAAR_DONE_PERCENT).length,
    completionPercentage: Math.round(
      group.levels.reduce((sum, l) => sum + (l.completionPercentage || 0), 0) / group.levels.length
    ),
  }));
  return { paths, individual };
};

/** Id of the "Individual Courses" tab (a path tab uses the path's id) */
export const INDIVIDUAL_TAB_ID = 'individual';

export interface LearningView<T extends PathLevel = PathLevel> {
  /** Tabs are shown: one per learning path, then "Individual Courses" when the learner has such courses */
  showTabs: boolean;
  /** The tab that is open: a path id, or INDIVIDUAL_TAB_ID */
  activeTabId: string | null;
  /** The open path (null on the individual tab or when the learner has no path) */
  openPath: LearningPathGroup<T> | null;
  /** The courses under the open tab, in the admin's order for a path */
  levels: T[];
}

/**
 * What the learner home shows for the chosen tab:
 * - no learning path: the course list as before, no tabs;
 * - otherwise: one tab per path (named after it) with its courses under it, and an "Individual Courses" tab
 *   when courses were assigned on their own. The first path is open until the learner picks another tab.
 */
export const resolveLearningView = <T extends PathLevel>(
  grouped: GroupedLevels<T>,
  selectedTabId: string | null
): LearningView<T> => {
  const { paths, individual } = grouped;
  if (paths.length === 0) {
    return { showTabs: false, activeTabId: null, openPath: null, levels: individual };
  }
  if (selectedTabId === INDIVIDUAL_TAB_ID && individual.length > 0) {
    return { showTabs: true, activeTabId: INDIVIDUAL_TAB_ID, openPath: null, levels: individual };
  }
  const openPath = paths.find((p) => p.id === selectedTabId) || paths[0];
  return { showTabs: true, activeTabId: openPath.id, openPath, levels: openPath.levels };
};
