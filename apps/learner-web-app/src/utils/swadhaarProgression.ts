/**
 * Swadhaar course progression rules, shared by the outlines (mobile + desktop home, module page,
 * desktop sidebar) and the lesson players.
 *
 * - An item (lesson / block) is DONE when:
 *     video      → watched to VIDEO_DONE_PERCENT (70%) by real playback (VideoBlob)
 *     PDF        → scrolled to the end (PdfScrollViewer)
 *     text, objectives, summary, FAQ, image → opened
 *     assessment → passed (by percentage)
 *   Saved progress maps to done when the tracking is completed (status 2) or its completionPercentage is
 *   at least ITEM_DONE_PERCENT — except an assessment that was submitted without passing (`notPassed`).
 * - STRICT ORDER: in the course's module ordering then lesson ordering, an item opens only when every
 *   item before it is done. An item already done stays open (revisit).
 * - SECTION UNLOCK: section N opens only when every item of all earlier sections is done.
 *
 * These rules are enforced in the app only; the LMS does not refuse a locked lesson.
 */

/** A video counts as watched once the furthest point reached is this share of it (skipping forward counts). */
export const VIDEO_DONE_PERCENT = 70;
/** Saved progress at or above this counts as done (existing progress keeps working). */
export const ITEM_DONE_PERCENT = 70;

export interface ProgressStatusLike {
  contentId?: string;
  status?: number;
  completionPercentage?: number;
  /** An assessment that was submitted without passing: never done, whatever its percentage */
  notPassed?: boolean;
  /** Module rows only: every lesson of the module is done (set when the module's lessons were read) */
  allDone?: boolean;
}

/** Whether a lesson's status row counts as done. */
export const isStatusDone = (s?: ProgressStatusLike | null): boolean => {
  if (!s) return false;
  if (s.status === 2) return true;
  if (s.notPassed) return false;
  return (Number(s.completionPercentage) || 0) >= ITEM_DONE_PERCENT;
};

/** Whether a module's status row (from the course module list, lessons not loaded) says the module is fully done. */
export const isSectionStatusDone = (s?: ProgressStatusLike | null): boolean => {
  if (!s) return false;
  if (typeof s.allDone === 'boolean') return s.allDone;
  return s.status === 2 || (Number(s.completionPercentage) || 0) >= 100;
};

export const buildProgressStatusMap = (list: ProgressStatusLike[] = []): Map<string, ProgressStatusLike> => {
  const map = new Map<string, ProgressStatusLike>();
  list.forEach((s) => {
    if (s?.contentId) map.set(s.contentId, s);
  });
  return map;
};

/** The pass mark of an LMS test lesson as a percentage (Task 53: passingPercentage, else passingMarks read as a %). */
export const lessonPassPercent = (lesson: any): number =>
  Number(lesson?.passingPercentage ?? lesson?.params?.passingPercentage ?? lesson?.passingMarks) || 0;

/**
 * Whether an LMS test lesson is passed, from the lesson (hierarchy-tracking shape) and its tracking:
 * passed when the server result is a pass (status completed) or the saved score / percentage meets the pass mark.
 */
export const isLmsTestPassed = (lesson: any): boolean => {
  const tracking = lesson?.tracking;
  const status = String(tracking?.status ?? '').toLowerCase();
  if (status === 'completed') return true;
  if (status !== 'submitted') return false;
  const passPct = lessonPassPercent(lesson);
  if (!passPct) return false;
  const total = Number(lesson?.totalMarks) || 0;
  const score = tracking?.score;
  const savedPct =
    total > 0 && score !== null && score !== undefined && Number.isFinite(Number(score))
      ? (Number(score) / total) * 100
      : Number(tracking?.completionPercentage) || 0;
  return savedPct >= passPct;
};

/* ─── Strict order ───────────────────────────────────────────── */

export interface ProgressionItemRef {
  identifier?: string;
  id?: string;
  _aliasIdentifiers?: string[];
}

export interface ProgressionSection {
  identifier?: string;
  id?: string;
  /** The section's items in order; null/undefined when the lessons are not loaded (the module status row decides) */
  items?: ProgressionItemRef[] | null;
}

export interface Progression {
  isItemDone: (id: string) => boolean;
  isItemUnlocked: (id: string) => boolean;
  isSectionDone: (id: string) => boolean;
  isSectionUnlocked: (id: string) => boolean;
  /** First item, in course order, that is not done (null when all are done or no items are loaded) */
  firstUnfinished: { sectionId: string; itemId: string } | null;
}

const idOf = (n: ProgressionItemRef | ProgressionSection) => (n.identifier || n.id || '') as string;

/**
 * Lock state of a course's sections and items. Sections must be in module ordering and their items in
 * lesson ordering (the order the LMS returns, sorted by `ordering`).
 */
/* ─── Unavailable content ─────────────────────────────────────── */

const SKIPPED_KEY = 'swadhaarSkippedUnavailable';

const readSkipped = (): string[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SKIPPED_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/**
 * Content that is missing or cannot be loaded must not block the learner: it is remembered on this device
 * and counts as done for the strict order, so the next lesson / module opens. Nothing is sent to the LMS.
 */
export const markItemSkipped = (id?: string) => {
  if (!id || typeof window === 'undefined') return;
  const list = readSkipped();
  if (!list.includes(id)) window.localStorage.setItem(SKIPPED_KEY, JSON.stringify([...list, id]));
};

export const computeProgression = (sections: ProgressionSection[], statusList: ProgressStatusLike[] = []): Progression => {
  const statusMap = buildProgressStatusMap(statusList);
  const skipped = new Set(readSkipped());
  const itemStatus = (item: ProgressionItemRef) => {
    const own = statusMap.get(idOf(item));
    if (own) return own;
    for (const alias of item._aliasIdentifiers || []) {
      const s = statusMap.get(alias);
      if (s) return s;
    }
    return undefined;
  };

  const itemDone = new Map<string, boolean>();
  const itemUnlocked = new Map<string, boolean>();
  const sectionDone = new Map<string, boolean>();
  const sectionUnlocked = new Map<string, boolean>();
  let firstUnfinished: Progression['firstUnfinished'] = null;

  // Every earlier item / section done so far
  let allEarlierDone = true;
  sections.forEach((section) => {
    const sectionId = idOf(section);
    sectionUnlocked.set(sectionId, allEarlierDone);
    if (!Array.isArray(section.items)) {
      const done = isSectionStatusDone(statusMap.get(sectionId));
      sectionDone.set(sectionId, done);
      allEarlierDone = allEarlierDone && done;
      return;
    }
    let sectionAllDone = true;
    section.items.forEach((item) => {
      const id = idOf(item);
      const done = isStatusDone(itemStatus(item)) || skipped.has(id);
      itemDone.set(id, done);
      // A done item stays open; otherwise it opens only after every earlier item is done
      itemUnlocked.set(id, done || allEarlierDone);
      if (!done && !firstUnfinished) firstUnfinished = { sectionId, itemId: id };
      if (!done) {
        allEarlierDone = false;
        sectionAllDone = false;
      }
    });
    sectionDone.set(sectionId, sectionAllDone);
  });

  const lookupItem = (map: Map<string, boolean>, id: string) => {
    if (map.has(id)) return map.get(id)!;
    // An alias of a merged item
    for (const section of sections) {
      for (const item of section.items || []) {
        if (item._aliasIdentifiers?.includes(id)) return map.get(idOf(item)) ?? false;
      }
    }
    return false;
  };

  return {
    isItemDone: (id) => lookupItem(itemDone, id),
    isItemUnlocked: (id) => lookupItem(itemUnlocked, id),
    isSectionDone: (id) => sectionDone.get(id) ?? false,
    isSectionUnlocked: (id) => sectionUnlocked.get(id) ?? false,
    firstUnfinished,
  };
};

/**
 * Sections of a course from its module nodes: a module whose lessons are loaded (children) lists them as its
 * items; a module listed without lessons (the LMS home lists) is judged by its own status row (`allDone`).
 */
export const sectionsFromModules = (modules: any[] = []): ProgressionSection[] => {
  const leaves = (node: any): ProgressionItemRef[] =>
    Array.isArray(node?.children) && node.children.length > 0 ? node.children.flatMap(leaves) : [node];
  return modules.map((m: any) => ({
    identifier: m.identifier || m.id,
    items: Array.isArray(m.children) && m.children.length > 0 ? m.children.flatMap(leaves) : null,
  }));
};

/**
 * Progression of a course from its lessons flattened in course order (module ordering, then lesson ordering),
 * each carrying `parentModuleId` — the shape the lesson players build from fetchSwadhaarCourseTree.
 */
export const computeProgressionFromFlatLessons = (
  lessons: (ProgressionItemRef & { parentModuleId?: string })[],
  statusList: ProgressStatusLike[] = []
): Progression => {
  const sections: ProgressionSection[] = [];
  const byId = new Map<string, ProgressionItemRef[]>();
  lessons.forEach((lesson) => {
    const sectionId = lesson.parentModuleId || '';
    let items = byId.get(sectionId);
    if (!items) {
      items = [];
      byId.set(sectionId, items);
      sections.push({ identifier: sectionId, items });
    }
    items.push(lesson);
  });
  return computeProgression(sections, statusList);
};

/* ─── Block types ────────────────────────────────────────────── */

export type SwadhaarBlockKind =
  | 'video'
  | 'pdf'
  | 'objectives'
  | 'summary'
  | 'faq'
  | 'intro'
  | 'hook'
  | 'concept'
  | 'analysis'
  | 'text'
  | 'image'
  | 'assessment'
  | 'link'
  | 'lesson';

/** The kind of an LMS lesson, from its format / subFormat only (the title is the admin's custom title). */
export const blockKindOf = (format?: string, subFormat?: string): SwadhaarBlockKind => {
  const f = String(format || '').toLowerCase();
  const sf = String(subFormat || '').toLowerCase();
  if (f === 'test') return 'assessment';
  if (f === 'video' || sf === 'video.youtube' || sf.startsWith('video')) return 'video';
  if (f === 'document' || sf === 'pdf' || sf.endsWith('.pdf')) return 'pdf';
  if (f === 'image' || sf === 'image') return 'image';
  if (sf === 'text.objectives') return 'objectives';
  if (sf === 'text.summary') return 'summary';
  if (sf === 'text.faq') return 'faq';
  if (sf === 'text.intro') return 'intro';
  if (sf === 'text.hook') return 'hook';
  if (sf === 'text.concept') return 'concept';
  if (sf === 'text.analysis') return 'analysis';
  if (f === 'text_and_media' || sf.startsWith('text')) return 'text';
  if (sf.includes('url') || f === 'event') return 'link';
  return 'lesson';
};

export const BLOCK_KIND_LABELS: Record<SwadhaarBlockKind, string> = {
  video: 'Video',
  pdf: 'PDF',
  objectives: 'Objectives',
  summary: 'Summary',
  faq: 'FAQ',
  intro: 'Introduction',
  hook: 'Hook',
  concept: 'Concept',
  analysis: 'Analysis',
  text: 'Text',
  image: 'Image',
  assessment: 'Assessment',
  link: 'Link',
  lesson: 'Lesson',
};
