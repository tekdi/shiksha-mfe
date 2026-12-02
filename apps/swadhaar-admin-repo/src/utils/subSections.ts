import { CourseHierarchy } from '@/services/CourseService';
import { readCourseItems, regularSections } from '@/utils/courseLevelItems';

/**
 * Sub-sections (1.a, 1.b…) are LMS sub-modules: modules whose parentId is the section's moduleId. Their ordering is
 * counted within the section. Learners see a section's own blocks first, then its sub-sections in order.
 */

/** 0 -> "a", 25 -> "z", 26 -> "aa" */
export const subSectionLetter = (index: number): string => {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
};

/** Section number "1" + index 0 -> "1.a" */
export const subSectionPrefix = (sectionNumber: string, index: number): string =>
  `${sectionNumber}.${subSectionLetter(index)}`;

/**
 * A section's number as admins see it: its place among the course's sections, not counting course-level items
 * (Objectives, Summary, FAQ, Assessment). Falls back to its ordering.
 */
export const sectionNumberOf = (course: CourseHierarchy | null, moduleId: string): string => {
  const sections = course?.children || [];
  const regular = regularSections(sections, readCourseItems(course, sections));
  const index = regular.findIndex((s) => ((s as any).moduleId || s.identifier) === moduleId);
  if (index >= 0) return String(index + 1);
  const section = sections.find((s) => ((s as any).moduleId || s.identifier) === moduleId);
  return String(section?.ordering || 1);
};
