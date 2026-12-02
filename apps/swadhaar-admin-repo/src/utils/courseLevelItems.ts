import {
  CourseHierarchy,
  CourseHierarchyChild,
  createModule,
  getCourseHierarchy,
  updateCourseDetails,
  updateLmsLesson,
  updateModule,
} from '@/services/CourseService';

/**
 * Course-level items: the course's Objectives, Summary, FAQ and final Assessment. Each is its own section (LMS
 * module) holding that block, recorded in the course's params.courseLevelItems as { kind: moduleId }. They are kept
 * in fixed places through the module ordering, which learners follow: Objectives first, then the course's other
 * sections, then Summary, FAQ and Assessment last. One of each per course.
 */
export type CourseItemKind = 'objectives' | 'summary' | 'faq' | 'assessment';

export const COURSE_ITEM_KINDS: CourseItemKind[] = ['objectives', 'summary', 'faq', 'assessment'];
const LEADING_KINDS: CourseItemKind[] = ['objectives'];
const TRAILING_KINDS: CourseItemKind[] = ['summary', 'faq', 'assessment'];

/** Section title a new item gets (the assessment's section is named after its test) */
export const COURSE_ITEM_SECTION_TITLES: Record<CourseItemKind, string> = {
  objectives: 'Course Objectives',
  summary: 'Summary',
  faq: 'Frequently Asked Questions (FAQs)',
  assessment: 'Assessment',
};

export const isCourseItemKind = (value: unknown): value is CourseItemKind =>
  typeof value === 'string' && (COURSE_ITEM_KINDS as string[]).includes(value);

const moduleIdOf = (section: CourseHierarchyChild): string => (section as any).moduleId || section.identifier;

/** Which course-level item a lesson is, from its format / subformat; null for any other block */
export const courseItemKindOfLesson = (lesson: CourseHierarchyChild): CourseItemKind | null => {
  const format = String(lesson.format || '').toLowerCase();
  const subFormat = String(lesson.subFormat || '').toLowerCase();
  if (format === 'test' || subFormat === 'assessment') return 'assessment';
  if (subFormat === 'text.objectives') return 'objectives';
  if (subFormat === 'text.summary') return 'summary';
  if (subFormat === 'text.faq') return 'faq';
  return null;
};

/** The recorded items whose section still exists in the course */
export const readCourseItems = (
  course: CourseHierarchy | null,
  sections: CourseHierarchyChild[]
): Partial<Record<CourseItemKind, CourseHierarchyChild>> => {
  const recorded = course?.params?.courseLevelItems;
  if (!recorded || typeof recorded !== 'object') return {};
  const byId = new Map(sections.map((s) => [moduleIdOf(s), s]));
  const items: Partial<Record<CourseItemKind, CourseHierarchyChild>> = {};
  COURSE_ITEM_KINDS.forEach((kind) => {
    const section = byId.get(recorded[kind]);
    if (section) items[kind] = section;
  });
  return items;
};

/** The course's other sections, in their order */
export const regularSections = (
  sections: CourseHierarchyChild[],
  items: Partial<Record<CourseItemKind, CourseHierarchyChild>>
): CourseHierarchyChild[] => {
  const itemIds = new Set(Object.values(items).map((s) => moduleIdOf(s as CourseHierarchyChild)));
  return sections.filter((s) => !itemIds.has(moduleIdOf(s)));
};

/** Every section in learner order: Objectives, the other sections, then Summary, FAQ, Assessment */
export const orderedSections = (
  regular: CourseHierarchyChild[],
  items: Partial<Record<CourseItemKind, CourseHierarchyChild>>
): CourseHierarchyChild[] => [
  ...LEADING_KINDS.flatMap((k) => (items[k] ? [items[k] as CourseHierarchyChild] : [])),
  ...regular,
  ...TRAILING_KINDS.flatMap((k) => (items[k] ? [items[k] as CourseHierarchyChild] : [])),
];

const isLmsId = (id?: string): id is string =>
  !!id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** Saves ordering 1, 2, 3... for the given order, patching only the sections whose ordering differs */
export const saveSectionOrder = async (ordered: CourseHierarchyChild[]): Promise<CourseHierarchyChild[]> => {
  await Promise.all(
    ordered.map((s, i) => {
      const id = moduleIdOf(s);
      return isLmsId(id) && s.ordering !== i + 1 ? updateModule(id, { ordering: i + 1 }) : null;
    })
  );
  return ordered.map((s, i) => ({ ...s, ordering: i + 1 }));
};

/** True when the sections are not in the fixed course-level order */
export const needsReorder = (
  sections: CourseHierarchyChild[],
  items: Partial<Record<CourseItemKind, CourseHierarchyChild>>
): boolean => {
  if (Object.keys(items).length === 0) return false;
  const ordered = orderedSections(regularSections(sections, items), items);
  return ordered.some((s, i) => s.ordering !== i + 1);
};

/** Reloads the course and puts its sections in the fixed order (after a section or item was added) */
export const normalizeCourseOrder = async (courseId: string): Promise<void> => {
  const course = await getCourseHierarchy(courseId);
  const sections = course.children || [];
  const items = readCourseItems(course, sections);
  if (!needsReorder(sections, items)) return;
  await saveSectionOrder(orderedSections(regularSections(sections, items), items));
};

/**
 * Records (or with moduleId null, forgets) which section is a course-level item, then reorders the sections.
 * The other course params are kept: the LMS replaces params as a whole.
 */
export const setCourseItem = async (courseId: string, kind: CourseItemKind, moduleId: string | null) => {
  const course = await getCourseHierarchy(courseId);
  const params = { ...(course.params || {}) };
  const current = { ...(params.courseLevelItems || {}) };
  if (moduleId) current[kind] = moduleId;
  else delete current[kind];
  await updateCourseDetails(courseId, { params: { ...params, courseLevelItems: current } });
  await normalizeCourseOrder(courseId);
};

const MAX_TITLE_ATTEMPTS = 5;

/** Creates a section; module titles are unique per course (archived ones keep theirs), so a taken title is numbered */
export const createItemSection = async (
  courseId: string,
  baseTitle: string,
  ordering: number,
  status: 'published' | 'unpublished'
): Promise<string> => {
  for (let attempt = 1; attempt <= MAX_TITLE_ATTEMPTS + 1; attempt++) {
    let title = baseTitle;
    if (attempt > MAX_TITLE_ATTEMPTS) title = `${baseTitle} ${Date.now().toString(36)}`;
    else if (attempt > 1) title = `${baseTitle} ${attempt}`;
    try {
      const res = await createModule({
        title,
        alias: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
        courseId,
        description: `<p>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
        image: '/uploads/module/default.png',
        ordering,
        status,
      });
      const moduleId = res?.result?.moduleId;
      if (!moduleId) throw new Error('No module id returned.');
      return moduleId;
    } catch (err: any) {
      if (err?.response?.status !== 409 || attempt > MAX_TITLE_ATTEMPTS) throw err;
    }
  }
  throw new Error('The section could not be created.');
};

/** One step of moving existing blocks into course-level items, as shown to the admin before it runs */
export interface CourseItemMove {
  kind: CourseItemKind;
  /** The section that becomes the item: an existing one holding only this block type, or a new one */
  fromSection: CourseHierarchyChild;
  lessons: CourseHierarchyChild[];
  /** The blocks share their section with other course-level blocks, so they move to a new section */
  newSection: boolean;
}

/**
 * Finds Objectives / Summary / FAQ / Assessment blocks that sit in sections made only of such blocks (a content
 * section with a quiz in the middle is left alone) for every item the course does not have yet. When several
 * sections qualify for one kind, the last one in the course is used and the others stay as normal sections.
 */
export const planCourseItemMoves = (
  sections: CourseHierarchyChild[],
  items: Partial<Record<CourseItemKind, CourseHierarchyChild>>
): CourseItemMove[] => {
  const candidates = regularSections(sections, items).filter((s) => {
    const lessons = s.children || [];
    // A section with sub-sections is a content section, never a course-level item
    return lessons.length > 0 && !(s.subSections || []).length && lessons.every((l) => courseItemKindOfLesson(l) !== null);
  });
  const moves: CourseItemMove[] = [];
  const sectionsKept = new Set<string>();
  COURSE_ITEM_KINDS.forEach((kind) => {
    if (items[kind]) return;
    const holding = candidates.filter((s) => (s.children || []).some((l) => courseItemKindOfLesson(l) === kind));
    const section = holding[holding.length - 1];
    if (!section) return;
    const lessons = (section.children || []).filter((l) => courseItemKindOfLesson(l) === kind);
    const kinds = new Set((section.children || []).map((l) => courseItemKindOfLesson(l)));
    // A mixed section stays as the item of one of its kinds (the assessment when it has one); the rest move out
    const keeper = kinds.has('assessment') ? 'assessment' : (COURSE_ITEM_KINDS.find((k) => kinds.has(k)) as CourseItemKind);
    const id = moduleIdOf(section);
    const newSection = kind !== keeper || sectionsKept.has(id);
    if (!newSection) sectionsKept.add(id);
    moves.push({ kind, fromSection: section, lessons, newSection });
  });
  return moves;
};

/** Runs the planned moves: new sections are created and the lessons moved into them (same lessons, so progress stays) */
export const applyCourseItemMoves = async (courseId: string, moves: CourseItemMove[]): Promise<void> => {
  const course = await getCourseHierarchy(courseId);
  const recorded: Record<string, string> = { ...(course.params?.courseLevelItems || {}) };
  const renames: Array<Promise<unknown>> = [];
  for (const move of moves) {
    const sourceId = moduleIdOf(move.fromSection);
    const status = move.fromSection.status === 'unpublished' ? 'unpublished' : 'published';
    if (move.newSection) {
      const moduleId = await createItemSection(courseId, COURSE_ITEM_SECTION_TITLES[move.kind], 999, status);
      for (const [i, lesson] of move.lessons.entries()) {
        await updateLmsLesson(lesson.lessonId || lesson.identifier, { courseId, moduleId, ordering: i + 1 });
      }
      recorded[move.kind] = moduleId;
    } else {
      recorded[move.kind] = sourceId;
      // A generic name ("1.6 Section") takes the item's name; the assessment's section is named after its test
      if (/^\d+(\.\d+)?\s*section$|^section\s*\d+(\.\d+)?$/i.test(move.fromSection.name.trim())) {
        const title = move.kind === 'assessment' ? move.lessons[0]?.name : COURSE_ITEM_SECTION_TITLES[move.kind];
        if (title) renames.push(updateModule(sourceId, { title }).catch(() => undefined));
      }
    }
  }
  await Promise.all(renames);
  await updateCourseDetails(courseId, { params: { ...(course.params || {}), courseLevelItems: recorded } });
  await normalizeCourseOrder(courseId);
};
