import { API_ENDPOINTS } from "./EndUrls";
import { post, get, put } from "./RestClient";
import { filterCoursesByLanguage, extractCourseLanguages, normalizeLanguageName } from "@learner/utils/courseLanguageUtils";
import { normalizeCourseHierarchy } from "@learner/utils/courseHierarchyNormalizer";
import { ITEM_DONE_PERCENT, isLmsTestPassed, isStatusDone } from "@learner/utils/swadhaarProgression";
import axios from "axios";
import {
  SWADHAAR_ACADEMIC_YEAR_ID,
  SWADHAAR_BASE_URL,
  SWADHAAR_ORGANISATION_ID,
  SWADHAAR_TENANT_ID,
} from "./SwadhaarAuthService";
import { filterToMyLearnerGroupCourses, getMyGroupRoles } from "@learner/utils/swadhaarReviewer";

/**
 * Service for Swadhaar specific API calls and data processing.
 */

/**
 * Queries Composite Search API for all live courses in the channel,
 * and extracts all unique contentLanguage values configured across those courses.
 */
export const fetchAvailableCourseLanguagesFromSearch = async (): Promise<string[]> => {
  const apiUrl = API_ENDPOINTS.compositeSearch;
  const body = {
    request: {
      filters: {
        status: ["Live", "live"],
        primaryCategory: ["Course"],
        channel: "swadhaar-channel",
      },
      query: "",
      limit: 100,
      offset: 0,
    },
  };

  try {
    const response = await post(apiUrl, body);
    const content = response?.data?.result?.content || [];

    const uniqueLanguages = new Set<string>();

    content.forEach((course: any) => {
      const extracted = extractCourseLanguages(course);
      extracted.forEach((lang) => {
        if (lang) uniqueLanguages.add(lang);
      });
    });

    const result = Array.from(uniqueLanguages);
    return result.length > 0 ? result : ['English'];
  } catch (error) {
    console.error('Error fetching course languages from search API:', error);
    return ['English'];
  }
};

const ENROLLED_COURSES_PAGE_SIZE = 100;

const stripHtml = (html?: string): string =>
  (html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const COMPLETED_LESSON_STATUSES = ['completed', 'submitted'];

/** Lesson tracking from the LMS, in the {contentId, status, completionPercentage} shape the home screens read. */
const toLessonStatus = (lesson: any) => {
  const tracking = lesson?.tracking;
  const percentage = tracking?.completionPercentage ?? 0;
  if (lesson?.format === 'test') {
    // An assessment is done only when passed: a pass result, or a saved score that meets the pass mark (by %).
    // A submitted attempt that did not pass stays open for a retake (RETAKE_UNTIL_PASS on the server).
    const passed = isLmsTestPassed(lesson);
    const attempted = Boolean(tracking?.status) && !['not_started', 'not-started'].includes(String(tracking.status).toLowerCase());
    return {
      contentId: lesson.lessonId,
      status: passed ? 2 : attempted || percentage > 0 ? 1 : 0,
      // Kept below the 70% done mark so no percentage-based screen counts a failed assessment as done
      completionPercentage: passed ? 100 : Math.min(percentage, ITEM_DONE_PERCENT - 1),
      notPassed: !passed,
    };
  }
  const completed = COMPLETED_LESSON_STATUSES.includes(tracking?.status);
  return {
    contentId: lesson.lessonId,
    status: completed ? 2 : percentage > 0 ? 1 : 0,
    completionPercentage: completed ? 100 : percentage,
  };
};

const lmsHeaders = (): Record<string, string> => ({
  Authorization: `Bearer ${localStorage.getItem('token')}`,
  tenantid: SWADHAAR_TENANT_ID,
  organisationid: SWADHAAR_ORGANISATION_ID,
  academicyearid: SWADHAAR_ACADEMIC_YEAR_ID,
});

const byOrdering = (a: any, b: any) => (a.ordering ?? 0) - (b.ordering ?? 0);

/** A sub-section (LMS sub-module) of a section, lettered a, b, c… in its `ordering` within the section. */
export interface SwadhaarSubSection {
  id: string;
  name: string;
  letter: string;
  index: number;
}

const toSubSection = (subModule: any, index: number): SwadhaarSubSection => ({
  id: subModule.moduleId,
  name: subModule.title,
  letter: String.fromCharCode(97 + (index % 26)),
  index,
});

/**
 * A course's modules as one flat, de-duplicated list. The tracking call already lists sub-modules flat
 * (with `parentId`); the plain hierarchy nests them under their section as `submodules`.
 */
const flattenModules = (modules: any[] = []): any[] => {
  const seen = new Set<string>();
  const out: any[] = [];
  const add = (m: any, parentId?: string) => {
    if (!m?.moduleId || seen.has(m.moduleId)) return;
    seen.add(m.moduleId);
    out.push(parentId && !m.parentId ? { ...m, parentId } : m);
    (m.submodules || []).forEach((s: any) => add(s, m.moduleId));
  };
  modules.forEach((m) => add(m));
  return out;
};

/**
 * Top-level sections (no parent, or a parent that is not a module of this course) in ordering, each with
 * its direct sub-modules in ordering. Sub-module ordering restarts within its parent, so the flat list
 * cannot be sorted as a whole.
 */
const groupSections = (modules: any[] = []): { section: any; subModules: any[] }[] => {
  const flat = flattenModules(modules);
  const ids = new Set(flat.map((m) => m.moduleId));
  const isTop = (m: any) => !m.parentId || !ids.has(m.parentId);
  return flat
    .filter(isTop)
    .sort(byOrdering)
    .map((section) => ({
      section,
      subModules: flat.filter((m) => !isTop(m) && m.parentId === section.moduleId).sort(byOrdering),
    }));
};

/**
 * A module's lessons in ordering, tagged with the module they really belong to (the LMS ties a lesson's
 * tracking to it) and, for a sub-section's lessons, the sub-section.
 */
const tagLessons = (lessons: any[] | null | undefined, moduleId: string, subSection?: SwadhaarSubSection) =>
  [...(lessons || [])].sort(byOrdering).map((lesson) => ({ ...lesson, _lmsModuleId: moduleId, _subSection: subSection }));

const toLessonNode = (lesson: any) => ({
  identifier: lesson.lessonId,
  name: lesson.title,
  lessonId: lesson.lessonId,
  format: lesson.format,
  subFormat: lesson.subFormat,
  ordering: lesson.ordering,
  mediaPath: lesson.media?.path,
  attemptId: lesson.tracking?.attempt?.attemptId,
  // The lesson's own LMS module (a sub-section's id for sub-section lessons); attempts must be started on it
  lmsModuleId: (lesson._lmsModuleId || lesson.moduleId) as string | undefined,
  ...(lesson._subSection ? { subSection: lesson._subSection as SwadhaarSubSection } : {}),
});

/** Module tracking, in the status shape the home screens read; used while the module's lessons are not loaded. */
const toModuleStatus = (module: any) => {
  const progress = module.tracking?.progress ?? 0;
  return {
    contentId: module.moduleId,
    status: progress >= 100 ? 2 : progress > 0 ? 1 : 0,
    completionPercentage: progress,
    // Lessons not read: the module counts as fully done only at 100% / completed
    allDone: progress >= 100 || module.tracking?.status === 'completed',
  };
};

/** One module's lessons with the learner's tracking (hierarchy/tracking/:userId?includeLessons=true&moduleId=…). */
const fetchTrackedModule = async (courseUrl: string, userId: string, moduleId: string): Promise<any> => {
  const response = await axios.get(`${courseUrl}/hierarchy/tracking/${userId}`, {
    params: { includeLessons: true, moduleId },
    headers: lmsHeaders(),
  });
  return response?.data?.result || {};
};

/**
 * Course modules with the learner's tracking
 * (GET lms-service/v1/courses/:courseId/hierarchy/tracking/:userId?includeModules=true).
 * The response lists modules without their lessons, so each module's own progress is returned as its
 * status; lessons are loaded per module by fetchSwadhaarModuleLessons. Only top-level sections are
 * returned; each lists its sub-sections (sub-modules) as `subSections`.
 */
const fetchCourseWithTracking = async (courseId: string, userId: string) => {
  const courseUrl = `${SWADHAAR_BASE_URL}/lms-service/v1/courses/${courseId}`;
  let result: any;
  let enrolled = true;
  try {
    const response = await axios.get(`${courseUrl}/hierarchy/tracking/${userId}`, {
      params: { includeModules: true },
      headers: lmsHeaders(),
    });
    result = response?.data?.result;
  } catch (err: any) {
    // A CFL/ARM can see a course their trainers are on without being enrolled in it themselves; the
    // tracking call refuses ("User is not enrolled"), so read the plain course structure (no progress).
    if (err?.response?.status !== 400) throw err;
    enrolled = false;
    const response = await axios.get(`${courseUrl}/hierarchy`, {
      params: { includeModules: true },
      headers: lmsHeaders(),
    });
    result = response?.data?.result;
  }
  const sections = groupSections(result?.modules || []);
  // A module's own tracking.progress can lag behind its lessons (the lesson screen already shows them
  // done), so derive module progress from the lessons' tracking, the same source the lesson screen uses.
  // A section's lessons include those of its sub-sections.
  const moduleStatuses = await Promise.all(
    sections.map(async ({ section: module, subModules }) => {
      const own = toModuleStatus(module);
      if (!enrolled) return own;
      try {
        const lessonLists = await Promise.all(
          [module, ...subModules].map((m: any) => fetchTrackedModule(courseUrl, userId, m.moduleId).then((r) => r.lessons || []))
        );
        const lessons = lessonLists.flat();
        // A section with no lessons has nothing to finish and does not hold the next one back
        if (lessons.length === 0) return { ...own, allDone: true };
        const lessonStatuses = lessons.map(toLessonStatus);
        const percent = Math.round(
          lessonStatuses.reduce((sum: number, s: any) => sum + (s.completionPercentage || 0), 0) / lessons.length
        );
        // The section's own module track ignores its sub-sections' lessons, so it cannot raise the figure then
        const fromLessons = subModules.length > 0 ? percent : Math.max(percent, own.completionPercentage);
        return {
          contentId: module.moduleId,
          status: fromLessons >= 100 ? 2 : fromLessons > 0 ? 1 : 0,
          completionPercentage: fromLessons,
          // Section unlock rule: the next section opens only when every lesson of this one is done
          allDone: lessonStatuses.every((s: any) => isStatusDone(s)),
        };
      } catch {
        return own;
      }
    })
  );
  return {
    name: result?.title as string,
    children: sections.map(({ section: module, subModules }) => ({
      identifier: module.moduleId,
      name: module.title,
      description: stripHtml(module.description),
      totalLessons: [module, ...subModules].reduce(
        (sum: number, m: any) => sum + (m.tracking?.totalLessons ?? m.lessons?.length ?? 0),
        0
      ),
      subSections: subModules.map(toSubSection),
      children: [],
    })),
    trackingStatus: moduleStatuses,
  };
};

/**
 * A course's modules (without lessons) and a learner's module-level progress: the signed-in user's,
 * or, for the CFL/ARM views, the trainer passed as `userId`.
 */
export const fetchSwadhaarCourseModules = async (courseId: string, userId?: string) =>
  fetchCourseWithTracking(courseId, userId || localStorage.getItem('userId') || '');

/**
 * One section's lessons with the learner's tracking
 * (GET lms-service/v1/courses/:courseId/hierarchy/tracking/:userId?includeLessons=true&moduleId=…):
 * its own lessons, then each sub-section's (sub-section order), every one carrying its real `lmsModuleId`
 * and sub-section lessons their `subSection`. `subSections` (from fetchSwadhaarCourseModules) saves
 * re-reading the course's module list.
 */
export const fetchSwadhaarModuleLessons = async (
  courseId: string,
  moduleId: string,
  userId?: string,
  subSections?: SwadhaarSubSection[]
) => {
  const courseUrl = `${SWADHAAR_BASE_URL}/lms-service/v1/courses/${courseId}`;
  const uid = userId || localStorage.getItem('userId') || '';
  let module: any;
  let lessons: any[];
  try {
    const [own, subs] = await Promise.all([
      fetchTrackedModule(courseUrl, uid, moduleId),
      subSections
        ? Promise.resolve(subSections)
        : axios
            .get(`${courseUrl}/hierarchy/tracking/${uid}`, { params: { includeModules: true }, headers: lmsHeaders() })
            .then((res: any) =>
              (groupSections(res?.data?.result?.modules || []).find((g) => g.section.moduleId === moduleId)?.subModules || [])
                .map(toSubSection)
            ),
    ]);
    const subLessons = await Promise.all(
      subs.map((sub: SwadhaarSubSection) => fetchTrackedModule(courseUrl, uid, sub.id).then((r) => tagLessons(r.lessons, sub.id, sub)))
    );
    module = own;
    lessons = [...tagLessons(own.lessons, moduleId), ...subLessons.flat()];
  } catch (err: any) {
    // Not enrolled (a CFL/ARM opening a course their trainers are on): read the plain course structure,
    // whose modules carry their lessons (and sub-modules theirs), without progress.
    if (err?.response?.status !== 400) throw err;
    const response = await axios.get(`${courseUrl}/hierarchy`, {
      params: { includeModules: true },
      headers: lmsHeaders(),
    });
    const entry = groupSections(response?.data?.result?.modules || []).find((g) => g.section.moduleId === moduleId);
    module = entry?.section || {};
    lessons = [
      ...tagLessons(module.lessons, moduleId),
      ...(entry?.subModules || []).flatMap((sub, i) => tagLessons(sub.lessons, sub.moduleId, toSubSection(sub, i))),
    ];
  }
  return {
    name: module.title as string,
    description: stripHtml(module.description),
    children: lessons.map(toLessonNode),
    trackingStatus: lessons.map(toLessonStatus),
  };
};

/**
 * Orders enrolled courses by learning path, then by the step the Path Builder saved (`params.pathwayStep`).
 * Courses of one path stay together; paths are ordered by their earliest course `ordering`; a course without
 * a step follows the stepped ones; courses in no path come last. The LMS lists courses by `ordering` (creation
 * order), which says nothing about the path's sequence.
 */
export const sortByLearningPath = (courses: any[]): any[] => {
  const MAX = Number.MAX_SAFE_INTEGER;
  const pathRank = new Map<string, number>();
  courses.forEach((course) => {
    const pathwayId = course.params?.pathwayId;
    if (pathwayId) pathRank.set(pathwayId, Math.min(pathRank.get(pathwayId) ?? MAX, course.ordering ?? MAX));
  });
  return [...courses].sort((a, b) => {
    const pathA = a.params?.pathwayId;
    const pathB = b.params?.pathwayId;
    if (!pathA !== !pathB) return pathA ? -1 : 1;
    if (pathA && pathB && pathA !== pathB) {
      return (pathRank.get(pathA) ?? MAX) - (pathRank.get(pathB) ?? MAX) || (pathA < pathB ? -1 : 1);
    }
    const stepA = Number(a.params?.pathwayStep) || MAX;
    const stepB = Number(b.params?.pathwayStep) || MAX;
    if (stepA !== stepB) return stepA < stepB ? -1 : 1;
    return (a.ordering ?? MAX) - (b.ordering ?? MAX);
  });
};

/** Path names already looked up (a learner's courses are listed again on every refresh) */
const pathwayNameCache = new Map<string, string | undefined>();

/**
 * The name of a learning path (GET user/v1/pathway/:id), for courses saved before the admin stored the name on them
 * (`params.pathwayName`). Best effort: the pathway service may not let this user read it, and then the courses
 * keep the generic name.
 */
const fetchPathwayName = async (pathwayId: string): Promise<string | undefined> => {
  if (pathwayNameCache.has(pathwayId)) return pathwayNameCache.get(pathwayId);
  try {
    const response = await axios.get(`${SWADHAAR_BASE_URL}/user/v1/pathway/${pathwayId}`, {
      headers: { ...lmsHeaders(), 'X-Tenant-Id': SWADHAAR_TENANT_ID },
      timeout: 8000,
    });
    const result = response?.data?.result;
    const name = (result?.pathway ?? result)?.name;
    if (typeof name === 'string' && name.trim()) {
      pathwayNameCache.set(pathwayId, name.trim());
      return name.trim();
    }
  } catch {
    /* not allowed or unavailable: the generic name stays */
  }
  // Remembered so a team of learners does not repeat a call that is refused
  pathwayNameCache.set(pathwayId, undefined);
  return undefined;
};

/** The groups a course was assigned to: the group it is linked to and every group enrolled in its path */
export const cohortIdsOf = (params: any): string[] =>
  Array.from(new Set([params?.cohortId, ...(Array.isArray(params?.enrolledCohortIds) ? params.enrolledCohortIds : [])].filter(Boolean)));

/**
 * Courses linked to a group (GET lms-service/v1/courses/search?cohortId=), for a group none of whose learners is
 * enrolled yet. Best effort: the search may not be open to this user, and then nothing is returned.
 */
export const fetchCohortCourses = async (cohortId: string): Promise<any[]> => {
  try {
    const response = await axios.get(`${SWADHAAR_BASE_URL}/lms-service/v1/courses/search`, {
      params: { cohortId, limit: 100, offset: 0, status: 'published' },
      headers: lmsHeaders(),
      timeout: 8000,
    });
    return response?.data?.result?.courses || [];
  } catch {
    return [];
  }
};

/** Every course a user is enrolled in (GET lms-service/v1/enrollments/users-courses?userId=), in learning path order. */
const fetchUserEnrollments = async (userId: string): Promise<any[]> => {
  const headers = lmsHeaders();
  const courses: any[] = [];
  let offset = 0;
  let total = 0;
  do {
    const response = await axios.get(`${SWADHAAR_BASE_URL}/lms-service/v1/enrollments/users-courses`, {
      params: { userId, limit: ENROLLED_COURSES_PAGE_SIZE, offset },
      headers,
    });
    const result = response?.data?.result;
    const page = result?.courses || [];
    courses.push(...page);
    total = result?.totalElements ?? courses.length;
    offset += ENROLLED_COURSES_PAGE_SIZE;
    if (page.length === 0) break;
  } while (courses.length < total);

  // Courses saved before the admin stored the path name on them: ask the pathway service, once per path
  const unnamedPathIds = Array.from(
    new Set(courses.filter((c) => c.params?.pathwayId && !c.params?.pathwayName).map((c) => c.params.pathwayId as string))
  );
  const fetchedNames = new Map<string, string>();
  await Promise.all(
    unnamedPathIds.map(async (id) => {
      const name = await fetchPathwayName(id);
      if (name) fetchedNames.set(id, name);
    })
  );
  const named = courses.map((c) =>
    c.params?.pathwayId && !c.params?.pathwayName && fetchedNames.has(c.params.pathwayId)
      ? { ...c, params: { ...c.params, pathwayName: fetchedNames.get(c.params.pathwayId) } }
      : c
  );

  return sortByLearningPath(named);
};

/** Language name of an LMS course (courses.language, else params.language); legacy courses without one are English. */
const courseLanguageOf = (course: any): string =>
  normalizeLanguageName(course?.language || course?.params?.language || '') || 'English';

/** The language the signed-in user picked for courses (English when none is saved). */
export const getSavedCourseLanguage = (): string => {
  if (typeof window === 'undefined') return 'English';
  return normalizeLanguageName(
    localStorage.getItem('swadhaarLanguage') || localStorage.getItem('contentLanguage') || 'English'
  ) || 'English';
};

/**
 * Languages of the courses the signed-in user is enrolled in (one enrollments call), English first.
 * The language picker offers only these.
 */
export const fetchSwadhaarEnrolledLanguages = async (): Promise<string[]> => {
  const userId = localStorage.getItem('userId');
  if (!userId) return ['English'];
  // My Learning: only the courses of the groups the user learns in (not those of groups they review)
  const courses = await filterToMyLearnerGroupCourses(await fetchUserEnrollments(userId));
  const languages = Array.from(new Set(courses.map(courseLanguageOf)));
  languages.sort((a, b) => (a === 'English' ? -1 : b === 'English' ? 1 : a.localeCompare(b)));
  return languages.length > 0 ? languages : ['English'];
};

/** A course or module counts as done at 70%, the same rule that unlocks the next level on the learner home. */
export const SWADHAAR_DONE_PERCENT = 70;

export type SwadhaarProgressStatus = 'completed' | 'in-progress' | 'locked';

const progressStatus = (percent: number, started = false): SwadhaarProgressStatus =>
  percent >= SWADHAAR_DONE_PERCENT ? 'completed' : percent > 0 || started ? 'in-progress' : 'locked';

const clampPercent = (value: number) => Math.min(100, Math.max(0, Math.round(value || 0)));

/**
 * Course progress as the average of its modules' progress — the same figure the trainer sees on
 * their own home (buildSwadhaarLevels / swadhaar-home), so CFL and trainer screens agree.
 */
const progressFromModules = (modules: any[]): number => {
  if (modules.length === 0) return 0;
  return clampPercent(modules.reduce((sum, m) => sum + (Number(m.tracking?.progress) || 0), 0) / modules.length);
};

/**
 * The course's top-level sections from the tracking module list, each with a tracking that also covers its
 * sub-sections (a section's own module track ignores them): progress weighted by lesson count, completed
 * only when the section and every sub-section are.
 */
const sectionsWithSubSectionTracking = (modules: any[]): any[] =>
  groupSections(modules).map(({ section, subModules }) => {
    if (subModules.length === 0) return section;
    const parts = [section, ...subModules];
    const weightOf = (m: any) => Number(m.tracking?.totalLessons) || 0;
    const totalWeight = parts.reduce((sum, m) => sum + weightOf(m), 0);
    const progress =
      totalWeight > 0
        ? parts.reduce((sum, m) => sum + (Number(m.tracking?.progress) || 0) * weightOf(m), 0) / totalWeight
        : parts.reduce((sum, m) => sum + (Number(m.tracking?.progress) || 0), 0) / parts.length;
    const allCompleted = parts.every((m) => m.tracking?.status === 'completed');
    const started = parts.some((m) => m.tracking?.status && m.tracking.status !== 'not_started');
    return {
      ...section,
      tracking: {
        ...section.tracking,
        progress,
        status: allCompleted ? 'completed' : started ? 'incomplete' : section.tracking?.status,
      },
    };
  });

export interface SwadhaarUserCourseProgress {
  courseId: string;
  name: string;
  ordering: number;
  /** 0-100 */
  progress: number;
  status: SwadhaarProgressStatus;
  completedModules: number;
  totalModules: number;
  /** False when the course's tracking could not be loaded; `progress` is then not a real figure */
  trackingLoaded: boolean;
  /** The learning path the course is in, and its step there (none for a course assigned on its own) */
  pathwayId?: string;
  pathwayName?: string;
  pathwayStep?: number;
  /** The groups the course was assigned to (params.cohortId and params.enrolledCohortIds) */
  cohortIds?: string[];
}

/**
 * Another user's (e.g. a trainer's) progress in each course they are enrolled in: their enrolments
 * (enrollments/users-courses?userId=) and each course's module tracking
 * (courses/:courseId/hierarchy/tracking/:userId?includeModules=true).
 */
export const fetchSwadhaarUserCourseProgress = async (userId: string): Promise<SwadhaarUserCourseProgress[]> => {
  const enrollments = await fetchUserEnrollments(userId);
  return Promise.all(
    enrollments.map(async (course, index) => {
      let modules: any[] = [];
      let courseTracking: any = null;
      let trackingLoaded = true;
      let courseTitleFromTracking = '';
      try {
        const response = await axios.get(
          `${SWADHAAR_BASE_URL}/lms-service/v1/courses/${course.courseId}/hierarchy/tracking/${userId}`,
          { params: { includeModules: true }, headers: lmsHeaders() }
        );
        modules = sectionsWithSubSectionTracking(response?.data?.result?.modules || []);
        courseTracking = response?.data?.result?.tracking;
        courseTitleFromTracking = response?.data?.result?.title || '';
      } catch (err) {
        console.warn(`Failed to load tracking of course ${course.courseId} for user ${userId}`, err);
        trackingLoaded = false;
      }
      const progress = progressFromModules(modules);
      const started = ['started', 'incomplete', 'submitted', 'completed'].includes(courseTracking?.status);
      return {
        courseId: course.courseId,
        // The course title from the enrolment, else from the tracking response, so a card never shows a
        // progress figure without the course it belongs to
        name: course.title || course.name || course.alias || courseTitleFromTracking || 'Course',
        ordering: course.ordering ?? index,
        progress,
        status: courseTracking?.status === 'completed' ? 'completed' : progressStatus(progress, started),
        completedModules: modules.filter(
          (m) => m.tracking?.status === 'completed' || (Number(m.tracking?.progress) || 0) >= SWADHAAR_DONE_PERCENT
        ).length,
        totalModules: modules.length,
        trackingLoaded,
        pathwayId: course.params?.pathwayId,
        pathwayName: course.params?.pathwayName,
        pathwayStep: Number(course.params?.pathwayStep) || undefined,
        cohortIds: cohortIdsOf(course.params),
      };
    })
  );
};

export interface SwadhaarLessonProgress {
  lessonId: string;
  name: string;
  format?: string;
  progress: number;
  status: SwadhaarProgressStatus;
  /** Set on a lesson of one of the module's sub-sections */
  subSection?: SwadhaarSubSection;
}

export interface SwadhaarModuleProgress {
  moduleId: string;
  name: string;
  progress: number;
  status: SwadhaarProgressStatus;
  lessons: SwadhaarLessonProgress[];
}

/**
 * A user's progress through one course, module by module and lesson by lesson
 * (courses/:courseId/hierarchy/tracking/:userId?includeModules=true&includeLessons=true).
 */
export const fetchSwadhaarUserCourseDetail = async (
  courseId: string,
  userId: string
): Promise<SwadhaarModuleProgress[]> => {
  const url = `${SWADHAAR_BASE_URL}/lms-service/v1/courses/${courseId}/hierarchy/tracking/${userId}`;
  const headers = lmsHeaders();

  // The course-level call lists modules but always returns empty `lessons`; a module's lessons only come
  // back when that module is requested on its own (moduleId), so fetch each module separately.
  const courseResponse = await axios.get(url, { params: { includeModules: true }, headers });
  const rawModules = courseResponse?.data?.result?.modules || [];
  // Top-level sections only; a section's sub-sections' lessons are listed after its own
  const sectionTracking = new Map<string, any>(
    sectionsWithSubSectionTracking(rawModules).map((s: any) => [s.moduleId, s.tracking])
  );

  const fetchLessons = async (moduleId: string, fallback: any[] = []): Promise<any[]> => {
    try {
      const moduleResponse = await axios.get(url, { params: { includeLessons: true, moduleId }, headers });
      return moduleResponse?.data?.result?.lessons || fallback;
    } catch (err) {
      console.warn(`Failed to fetch lessons for module ${moduleId}`, err);
      return fallback;
    }
  };

  return Promise.all(
    groupSections(rawModules).map(async ({ section, subModules }): Promise<SwadhaarModuleProgress> => {
      const courseModule = { ...section, tracking: sectionTracking.get(section.moduleId) ?? section.tracking };
      const lessonLists = await Promise.all([
        fetchLessons(section.moduleId, section.lessons).then((l) => tagLessons(l, section.moduleId)),
        ...subModules.map((sub: any, i: number) =>
          fetchLessons(sub.moduleId, sub.lessons).then((l) => tagLessons(l, sub.moduleId, toSubSection(sub, i)))
        ),
      ]);

      const lessons: SwadhaarLessonProgress[] = lessonLists.flat().map((lesson: any) => {
        const lessonStatus = toLessonStatus(lesson);
        const progress = clampPercent(lessonStatus.completionPercentage);
        return {
          lessonId: lesson.lessonId,
          name: lesson.title,
          format: lesson.format,
          progress,
          status: lessonStatus.status === 2 ? 'completed' : lessonStatus.status === 1 ? 'in-progress' : 'locked',
          ...(lesson._subSection ? { subSection: lesson._subSection } : {}),
        };
      });
      const progress =
        lessons.length > 0
          ? clampPercent(lessons.reduce((sum, l) => sum + l.progress, 0) / lessons.length)
          : clampPercent(Number(courseModule.tracking?.progress) || 0);
      return {
        moduleId: courseModule.moduleId,
        name: courseModule.title,
        progress,
        status: progressStatus(progress, courseModule.tracking?.status && courseModule.tracking.status !== 'not_started'),
        lessons,
      };
    })
  );
};

/**
 * Courses a learner is enrolled in, from the Swadhaar LMS (enrollments/users-courses), shaped like the
 * course nodes the Swadhaar home screens already render. Each course carries its modules (`children`)
 * and the learner's module tracking (`trackingStatus`). Defaults to the signed-in user; the CFL/ARM
 * views pass a trainer's `userId`.
 */
export const fetchSwadhaarEnrolledCourses = async (forUserId?: string, languageOverride?: string): Promise<any[]> => {
  const userId = forUserId || localStorage.getItem('userId');
  if (!userId) return [];

  let courses = await fetchUserEnrollments(userId);
  // The signed-in user's own courses (My Learning): only those of the groups they learn in, not those of
  // the groups they review. Another user's courses (forUserId, team screens) are shown as enrolled.
  if (!forUserId) {
    courses = await filterToMyLearnerGroupCourses(courses);
    // A course the admin assigned to this user personally (not through a group they learn in) is "individual":
    // My Learning lists it apart from the learning paths of their groups, under its path name
    const roles = await getMyGroupRoles();
    const learnerGroupIds = new Set((roles?.learner || []).map((g) => g.cohortId));
    courses = courses.map((course) => {
      const assignedUsers: string[] = Array.isArray(course.params?.enrolledUserIds) ? course.params.enrolledUserIds : [];
      const inMyGroup = cohortIdsOf(course.params).some((id) => learnerGroupIds.has(id));
      return { ...course, _individual: !course.params?.pathwayId || (assignedUsers.includes(userId) && !inMyGroup) };
    });
  }
  // Only the courses in the viewer's preferred language (English when none is saved)
  if (languageOverride) {
    const wanted = normalizeLanguageName(languageOverride);
    courses = courses.filter((course) => courseLanguageOf(course) === wanted);
  }

  return Promise.all(
    courses.map(async (course) => {
      const hierarchy = await fetchCourseWithTracking(course.courseId, userId).catch((err) => {
        console.warn(`Failed to fetch modules for course ${course.courseId}`, err);
        return { name: course.title, children: [], trackingStatus: [] };
      });
      return {
        identifier: course.courseId,
        name: course.title,
        description: course.shortDescription || stripHtml(course.description),
        posterImage: course.image,
        language: courseLanguageOf(course),
        pathwayId: course.params?.pathwayId,
        pathwayStep: course.params?.pathwayStep,
        pathwayName: course.params?.pathwayName,
        individuallyAssigned: !!course._individual,
        children: hierarchy.children,
        trackingStatus: hierarchy.trackingStatus,
      };
    })
  );
};

/**
 * A course as modules and lessons with the learner's tracking: one hierarchy-tracking call for the
 * modules, then one per module for its lessons. Shaped like the Sunbird hierarchy the lesson screens
 * walk (course → modules → lessons), with `trackingStatus` for the progress of every lesson.
 */
export interface SwadhaarLevel {
  id: string;
  name: string;
  description?: string;
  completedModules: number;
  totalModules: number;
  completionPercentage: number;
  isUnlocked: boolean;
  /** Module nodes for SwadhaarLevelAccordion */
  rawChildren: any[];
  /** The learning path the course is in (none for a course assigned on its own) */
  pathwayId?: string;
  pathwayName?: string;
}

/**
 * Course cards for the level accordions, built the way the trainer's own home builds them: a node's
 * progress is the average of its leaves (modules, while their lessons are not loaded), a module or
 * course is done at 70%, and a course unlocks once the previous one is done.
 * `status` defaults to the courses' own `trackingStatus`.
 */
export const buildSwadhaarLevels = (
  courses: any[],
  status: any[] = courses.flatMap((course: any) => course.trackingStatus || [])
): SwadhaarLevel[] => {
  const statusById = new Map<string, any>();
  status.forEach((s: any) => s?.contentId && statusById.set(s.contentId, s));

  const leafTotals = (node: any): { total: number; completed: number } => {
    const children = node.children || [];
    if (children.length === 0) {
      const s = statusById.get(node.identifier || node.id);
      const perc = s?.completionPercentage ?? (s?.status === 2 ? 100 : 0);
      return { total: 1, completed: perc / 100 };
    }
    return children.reduce(
      (acc: { total: number; completed: number }, child: any) => {
        const r = leafTotals(child);
        return { total: acc.total + r.total, completed: acc.completed + r.completed };
      },
      { total: 0, completed: 0 }
    );
  };
  const percentOf = (node: any) => {
    const { total, completed } = leafTotals(node);
    return total > 0 ? (completed / total) * 100 : 0;
  };

  let previousPercent = 100;
  return courses.map((course: any, idx: number) => {
    const modules = course.children || [];
    const percent = percentOf(course);
    // The unlock chain runs inside a learning path: the first course of the next path starts open, and a course
    // assigned on its own (no path) has no sequence, so it is always open
    const startsPath = !course.pathwayId || idx === 0 || courses[idx - 1]?.pathwayId !== course.pathwayId;
    const isUnlocked = startsPath || Math.round(previousPercent) >= SWADHAAR_DONE_PERCENT;
    previousPercent = percent;
    return {
      id: course.identifier,
      name: course.name,
      description: course.description,
      completedModules: isUnlocked
        ? modules.filter((m: any) => Math.round(percentOf(m)) >= SWADHAAR_DONE_PERCENT).length
        : 0,
      totalModules: modules.length,
      completionPercentage: isUnlocked ? Math.round(percent) : 0,
      isUnlocked,
      rawChildren: modules,
      pathwayId: course.pathwayId,
      pathwayName: course.pathwayName,
    };
  });
};

export const fetchSwadhaarCourseTree = async (courseId: string) => {
  const course = await fetchCourseWithTracking(courseId, localStorage.getItem('userId') || '');
  const modules = await Promise.all(
    course.children.map(async (module: any) => {
      const detail = await fetchSwadhaarModuleLessons(courseId, module.identifier, undefined, module.subSections);
      return { ...module, contentType: 'CourseUnit', children: detail.children, trackingStatus: detail.trackingStatus };
    })
  );
  return {
    identifier: courseId,
    name: course.name,
    children: modules,
    trackingStatus: modules.flatMap((module: any) => module.trackingStatus),
  };
};

/** One lesson with its media (GET lms-service/v1/lessons/:lessonId). */
export const fetchSwadhaarLesson = async (lessonId: string): Promise<any> => {
  const response = await axios.get(`${SWADHAAR_BASE_URL}/lms-service/v1/lessons/${lessonId}`, {
    headers: lmsHeaders(),
  });
  return response?.data?.result;
};

/**
 * Starts the learner's attempt on a lesson (POST lms-service/v1/tracking/lesson/attempt/:lessonId);
 * returns the attempt, whose `lessonTrackId` is the id progress is saved to.
 */
export const startSwadhaarLessonAttempt = async (lessonId: string, courseId: string, moduleId: string): Promise<any> => {
  const response = await axios.post(
    `${SWADHAAR_BASE_URL}/lms-service/v1/tracking/lesson/attempt/${lessonId}`,
    { courseId, moduleId },
    { params: { userId: localStorage.getItem('userId') }, headers: { ...lmsHeaders(), 'Content-Type': 'application/json' } }
  );
  return response?.data?.result;
};

/**
 * Saves the learner's progress on a lesson attempt (PATCH lms-service/v1/tracking/attempts/progress/:attemptId).
 * `totalContent` and `currentPosition` are in the lesson's own units (seconds, pages, or a 0–100 scale).
 */
export const updateSwadhaarAttemptProgress = async (
  attemptId: string,
  body: {
    status: 'completed' | 'incomplete';
    lessonId: string;
    totalContent: number;
    currentPosition: number;
    timeSpent: number;
    completionPercentage?: number;
    score?: number;
  }
): Promise<any> => {
  const response = await axios.patch(
    `${SWADHAAR_BASE_URL}/lms-service/v1/tracking/attempts/progress/${attemptId}`,
    body,
    { params: { userId: localStorage.getItem('userId') }, headers: { ...lmsHeaders(), 'Content-Type': 'application/json' } }
  );
  return response?.data?.result;
};

const ASSESSMENT_BASE = `${SWADHAAR_BASE_URL}/assessment/v1`;
const assessmentHeaders = () => ({ ...lmsHeaders(), 'Content-Type': 'application/json' });

/** A test with its sections and questions, without the answer key (GET assessment/v1/tests/:testId/hierarchy). */
export const fetchSwadhaarTest = async (testId: string): Promise<any> => {
  const response = await axios.get(`${ASSESSMENT_BASE}/tests/${testId}/hierarchy`, { headers: assessmentHeaders() });
  return response?.data?.result;
};

/** The learner's attempts on a test: canResume / canAttempt / lastAttempt (GET assessment/v1/tests/:testId/users/:userId/status). */
export const fetchSwadhaarTestStatus = async (testId: string): Promise<any> => {
  const response = await axios.get(
    `${ASSESSMENT_BASE}/tests/${testId}/users/${localStorage.getItem('userId')}/status`,
    { headers: assessmentHeaders() }
  );
  return response?.data?.result;
};

/** An in-progress attempt with its saved answers (GET assessment/v1/attempts/:attemptId/resume/:userId). */
export const resumeSwadhaarTestAttempt = async (attemptId: string): Promise<any> => {
  const response = await axios.get(
    `${ASSESSMENT_BASE}/attempts/${attemptId}/resume/${localStorage.getItem('userId')}`,
    { headers: assessmentHeaders() }
  );
  return response?.data?.result;
};

/** Starts the learner's attempt on a test (POST assessment/v1/attempts/start/:testId). */
export const startSwadhaarTestAttempt = async (testId: string): Promise<any> => {
  const response = await axios.post(
    `${ASSESSMENT_BASE}/attempts/start/${testId}`,
    {},
    { headers: assessmentHeaders() }
  );
  return response?.data?.result;
};

/**
 * Answer sheet of a finished attempt (GET assessment/v1/attempts/:attemptId/answersheet?userId=):
 * { attempt: { score, result, ... }, answers: [{ questionId, userAnswer: { selectedOptions }, isCorrect }] }.
 */
export const fetchSwadhaarAttemptAnswers = async (attemptId: string): Promise<any> => {
  const response = await axios.get(`${ASSESSMENT_BASE}/attempts/${attemptId}/answersheet`, {
    params: { userId: localStorage.getItem('userId') },
    headers: assessmentHeaders(),
  });
  return response?.data?.result;
};

/** A clear message for the errors the Swadhaar middleware answers with (401, 403, 404, 400 max attempts). */
export const swadhaarErrorMessage = (err: any): string => {
  const status = err?.response?.status;
  const apiMessage: string = err?.response?.data?.params?.errmsg || err?.response?.data?.message || '';
  if (status === 401) return 'Your session has expired. Please log in again.';
  if (status === 403) return 'You are not allowed to do this.';
  if (status === 404 && /course not found/i.test(apiMessage)) return 'This course is not published yet.';
  if (/max attempts reached/i.test(apiMessage)) return 'You have no attempts left for this lesson.';
  return apiMessage || err?.message || 'Something went wrong. Please try again.';
};

export interface SwadhaarTestAnswer {
  questionId: string;
  answer: { selectedOptionIds: string[] };
}

/** Saves the learner's answers (POST assessment/v1/attempts/:attemptId/answers, body { answers: [...] }). */
export const saveSwadhaarTestAnswers = async (
  attemptId: string,
  answers: SwadhaarTestAnswer[],
  timeSpent: number
): Promise<any> => {
  const response = await axios.post(`${ASSESSMENT_BASE}/attempts/${attemptId}/answers`, { answers, timeSpent }, {
    headers: assessmentHeaders(),
  });
  return response?.data?.result;
};

/** Submits the attempt for scoring (POST assessment/v1/attempts/:attemptId/submit). */
export const submitSwadhaarTestAttempt = async (attemptId: string): Promise<any> => {
  const response = await axios.post(`${ASSESSMENT_BASE}/attempts/${attemptId}/submit`, {}, {
    headers: assessmentHeaders(),
  });
  return response?.data?.result;
};

/** The learner's attempt on a lesson (GET lms-service/v1/tracking/attempts/:attemptId/:userId). */
export const fetchSwadhaarAttempt = async (attemptId: string): Promise<any> => {
  const response = await axios.get(
    `${SWADHAAR_BASE_URL}/lms-service/v1/tracking/attempts/${attemptId}/${localStorage.getItem('userId')}`,
    { headers: lmsHeaders() }
  );
  return response?.data?.result;
};

/**
 * Enrolled courses; when a language is given only the courses in that language are returned
 * (English, Hindi or Marathi shows just that language's courses).
 */
export const fetchSwadhaarLevelCourses = async (languageOverride?: string): Promise<any[]> => {
  return fetchSwadhaarEnrolledCourses(undefined, languageOverride);
};

export const getCourseHierarchy = async (courseId: string): Promise<any> => {
  const apiUrl = API_ENDPOINTS.courseHierarchy(courseId);
  try {
    const response = await get(apiUrl);
    const content = response?.data?.result?.content;
    return normalizeCourseHierarchy(content);
  } catch (error) {
    console.error(`Error fetching hierarchy for course ${courseId}:`, error);
    throw error;
  }
};

/** Template used when the admin has not linked one to the course. */
export const SWADHAAR_DEFAULT_CERTIFICATE_TEMPLATE_ID = 'cmw42kbhz0002qe0j6of0uzy3';

/**
 * Certificate template attached to a course by the admin (stored as `params.certificateTemplateId`);
 * falls back to the Swadhaar default template when the course has none.
 * GET lms-service/v1/courses/:courseId
 */
export const getCourseCertificateTemplateId = async (courseId: string): Promise<string> => {
  try {
    const response = await axios.get(`${SWADHAAR_BASE_URL}/lms-service/v1/courses/${courseId}`, {
      headers: lmsHeaders(),
    });
    return response?.data?.result?.params?.certificateTemplateId || SWADHAAR_DEFAULT_CERTIFICATE_TEMPLATE_ID;
  } catch (error) {
    console.error(`Error fetching certificate template for course ${courseId}:`, error);
    return SWADHAAR_DEFAULT_CERTIFICATE_TEMPLATE_ID;
  }
};

const CERTIFICATE_BASE = `${SWADHAAR_BASE_URL}/lms-service/v1/certificate`;
const certificateHeaders = () => ({ ...lmsHeaders(), 'Content-Type': 'application/json' });

/** The credential id (did:rcw:...) of a certificate row or issue result. */
const credentialIdOf = (value: any): string | undefined =>
  value?.certificateId ||
  value?.credentialId ||
  // issue answers { credential: { credential: { id: 'did:rcw:...' }, credentialSchemaId, ... }, certificates, summary }
  value?.credential?.credential?.id ||
  value?.credential?.id ||
  value?.id;

/** The learner's certificate for a course, or null (POST lms-service/v1/certificate/user-certificates). */
export const getSwadhaarCourseCertificate = async (courseId: string): Promise<{ credentialId: string } | null> => {
  const response = await axios.post(
    `${CERTIFICATE_BASE}/user-certificates`,
    { userIds: [localStorage.getItem('userId')], courseIds: [courseId], page: 1, limit: 10 },
    { headers: certificateHeaders() }
  );
  const result = response?.data?.result;
  const rows: any[] = Array.isArray(result) ? result : result?.certificates || result?.data || result?.rows || [];
  const row = rows.find((r) => r?.contextId === courseId) || rows[0];
  const credentialId = credentialIdOf(row);
  return credentialId ? { credentialId } : null;
};

/**
 * Issues the certificate of a completed course (POST lms-service/v1/certificate/issue). The LMS takes the
 * template from the course's linked certificate template and answers with the credential id.
 */
export const issueSwadhaarCertificate = async (courseId: string, courseName: string): Promise<string | undefined> => {
  const now = new Date();
  const response = await axios.post(
    `${CERTIFICATE_BASE}/issue`,
    {
      userId: localStorage.getItem('userId') || '',
      courseId,
      courseName,
      firstName: localStorage.getItem('firstName') || localStorage.getItem('name') || 'Learner',
      middleName: '',
      lastName: localStorage.getItem('lastName') || '',
      issuanceDate: now.toISOString(),
      expirationDate: new Date(new Date(now).setFullYear(now.getFullYear() + 20)).toISOString(),
    },
    { headers: certificateHeaders() }
  );
  return credentialIdOf(response?.data?.result);
};

/** The credential id of the learner's certificate for a course: the existing one, or a newly issued one. */
export const ensureSwadhaarCertificate = async (courseId: string, courseName: string): Promise<string> => {
  const existing = await getSwadhaarCourseCertificate(courseId);
  if (existing) return existing.credentialId;
  const issued = await issueSwadhaarCertificate(courseId, courseName);
  const credentialId = issued || (await getSwadhaarCourseCertificate(courseId))?.credentialId;
  if (!credentialId) throw new Error('The certificate could not be issued.');
  return credentialId;
};

/** The certificate as HTML (POST lms-service/v1/certificate/render). */
export const renderSwadhaarCertificate = async (credentialId: string, templateId: string): Promise<string> => {
  const response = await axios.post(`${CERTIFICATE_BASE}/render`, { credentialId, templateId }, { headers: certificateHeaders() });
  const data = response?.data;
  return typeof data === 'string' ? data : data?.result || '';
};

/** The certificate as a PDF (POST lms-service/v1/certificate/render-PDF). */
export const downloadSwadhaarCertificatePdf = async (credentialId: string, templateId: string): Promise<Blob> => {
  const response = await axios.post(
    `${CERTIFICATE_BASE}/render-PDF`,
    { credentialId, templateId },
    { headers: { ...certificateHeaders(), Accept: 'application/pdf' }, responseType: 'blob' }
  );
  return response.data;
};

export const getQuestions = async (ids: string[]): Promise<any[]> => {
  const apiUrl = API_ENDPOINTS.questionList;

  // Deduplicate and filter out empty/falsy IDs
  const uniqueIds = [...new Set(ids.filter(id => id && typeof id === 'string' && id.trim().length > 0))];
  if (uniqueIds.length === 0) return [];

  // Attempt batch fetch first (max 25 per batch to avoid 400 errors from large payloads)
  const BATCH_SIZE = 25;
  const allQuestions: any[] = [];

  for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
    const batchIds = uniqueIds.slice(i, i + BATCH_SIZE);
    const batchBody = {
      request: {
        search: {
          identifier: batchIds,
        },
      },
    };

    try {
      const response = await post(apiUrl, batchBody);
      if (response?.data?.params?.status === 'successful') {
        const questions = response?.data?.result?.questions || [];
        allQuestions.push(...questions);
        continue;
      }
      throw new Error(response?.data?.params?.errmsg || 'Batch fetch failed');
    } catch (error) {
      console.warn(`Batch question fetch failed for batch starting at ${i}, falling back to individual requests`);
      
      // Fallback: Fetch one-by-one to isolate invalid identifiers
      const fetchOne = async (id: string) => {
        const body = { request: { search: { identifier: [id] } } };
        try {
          const resp = await post(apiUrl, body);
          return resp?.data?.result?.questions?.[0] || null;
        } catch (err) {
          // Silently skip invalid question IDs (e.g. section IDs)
          return null;
        }
      };

      const results = await Promise.all(batchIds.map(fetchOne));
      allQuestions.push(...results.filter(Boolean));
    }
  }

  return allQuestions;
};

export const getUserCourseStatus = async (
  userId: string,
  courseId: string,
  academicYearId: string,
  tenantId: string
): Promise<any> => {
  const apiUrl = API_ENDPOINTS.userCertStatusGet;
  const headers = {
    academicyearid: academicYearId,
    tenantid: tenantId,
  };
  const body = { userId, courseId };

  try {
    const response = await post(apiUrl, body, headers);
    return response?.data?.data;
  } catch (error) {
    console.error(`Error fetching course status for user ${userId}:`, error);
    throw error;
  }
};

export const createCourseEnrollment = async (
  userId: string,
  courseId: string,
  academicYearId: string,
  tenantId: string
): Promise<any> => {
  const apiUrl = API_ENDPOINTS.userCertStatusCreate;
  const headers = {
    academicyearid: academicYearId,
    tenantid: tenantId,
  };
  const body = { userId, courseId };

  try {
    const response = await post(apiUrl, body, headers);
    return response?.data;
  } catch (error) {
    console.error(`Error enrolling user ${userId} in course ${courseId}:`, error);
    throw error;
  }
};

/**
 * Tracks a click on a course, module, or subtopic by creating/updating status.
 * Retrieves required IDs from localStorage.
 */
export const trackCourseClick = async (courseId: string, contentId?: string): Promise<any> => {
  if (typeof window === "undefined") return;

  const userId = localStorage.getItem("userId");
  const academicYearId = localStorage.getItem("academicYearId");
  const tenantId = localStorage.getItem("tenantId");

  if (!userId || !academicYearId || !tenantId) {
    console.warn("Required IDs missing for status tracking:", { userId, academicYearId, tenantId });
    return;
  }

  try {
    const res = await createCourseEnrollment(userId, courseId, academicYearId, tenantId);
    // If a contentId is provided, also track that specific content
    if (contentId) {
      await createCourseEnrollment(userId, contentId, academicYearId, tenantId);
      await updateContentStatus({
        userId,
        courseId: courseId,
        contentId: contentId,
        status: 1,
        completionPercentage: 0,
      }).catch(e => console.warn('Secondary status update failed:', e));
    }
    return res;
  } catch (error) {
    console.error(`Status tracking failed for course ${courseId}:`, error);
  }
};

export const getContentCourseStatus = async (
  userIds: string[],
  courseIds: string[],
  tenantId: string
): Promise<any[]> => {
  const apiUrl = API_ENDPOINTS.contentCourseStatus;
  const academicYearId = localStorage.getItem("academicYearId") || "";
  const headers = {
    tenantid: tenantId,
    academicyearid: academicYearId,
  };
  const body = { userId: userIds, courseId: courseIds };

  try {
    const response = await post(apiUrl, body, headers);
    const rawData = response?.data?.data || response?.data?.result?.data || [];

    // Raw response logging removed to reduce console noise

    // Transform the response to a flat list of { contentId, status, completionPercentage }
    const transformedStatus: any[] = [];

    const processUserItem = (userItem: any) => {
      if (userItem.course && Array.isArray(userItem.course)) {
          userItem.course.forEach((courseItem: any) => {
            const cid = courseItem.contentId || courseItem.courseId;
            if (cid) {
              let statusVal = 0;
              const statusRaw = String(courseItem.status || '').toLowerCase();
              if (
                statusRaw === 'completed' || 
                courseItem.status === 2 || 
                courseItem.completed === true ||
                (typeof courseItem.completed === 'number' && courseItem.completed > 0 && !courseItem.children)
              ) {
                statusVal = 2;
              } else if (
                statusRaw === 'in-progress' || 
                courseItem.in_progress > 0 || 
                courseItem.status === 1 ||
                courseItem.completed > 0
              ) {
                statusVal = 1;
              }
            
            // Extract attempts count - Prioritize dedicated fields from backend
            let attemptsCount = 1;
            if (courseItem.attempts !== undefined && courseItem.attempts !== null) {
              attemptsCount = Number(courseItem.attempts);
            } else if (courseItem.totalAttempts !== undefined && courseItem.totalAttempts !== null) {
              attemptsCount = Number(courseItem.totalAttempts);
            } else if (courseItem.attemptCount !== undefined && courseItem.attemptCount !== null) {
              attemptsCount = Number(courseItem.attemptCount);
            } else {
              // Fallback calculation: Sum of in-progress and completed items
              attemptsCount = (courseItem.in_progress || 0) + (courseItem.completed || 0);
            }

            const existing = transformedStatus.find(s => s.contentId === cid);
            const defaultProgress = statusVal === 2 ? 100 : 0;
            
            // CLEANUP: Many backend responses default in-progress to 10%
            // We want to force it to 0% for quizzes or until significant video progress is made.
            let cleanPercentage = courseItem.completionPercentage ?? defaultProgress;
            if (statusVal === 1 && cleanPercentage === 10) {
              cleanPercentage = 0;
            }

            if (existing) {
              existing.status = Math.max(existing.status, statusVal);
              // Force 100% if completed, otherwise use clean percentage
              const finalPerc = statusVal === 2 ? 100 : cleanPercentage;
              existing.completionPercentage = Math.max(existing.completionPercentage, finalPerc);
              existing.attempts = Math.max(existing.attempts || 0, attemptsCount);
            } else {
              transformedStatus.push({ 
                contentId: cid, 
                status: statusVal, 
                completionPercentage: statusVal === 2 ? 100 : cleanPercentage,
                attempts: attemptsCount
              });
            }
          }

          if (courseItem.completed_list && Array.isArray(courseItem.completed_list)) {
            const parentId = courseItem.contentId || courseItem.courseId;
            courseItem.completed_list.forEach((id: string) => {
              // Skip self-referential entries (parent marking itself as completed)
              if (id === parentId) return;

              // NOTE: The Swadhaar backend records lesson completion ONLY in the parent
              // course aggregate's completed_list. Per-lesson dedicated rows always show
              // completed:0 because they are not the authoritative source. We trust the
              // parent's completed_list directly — only skip self-referential entries.

              const existing = transformedStatus.find(s => s.contentId === id);
              if (existing) {
                existing.status = 2;
                existing.completionPercentage = 100;
              } else {
                transformedStatus.push({ contentId: id, status: 2, completionPercentage: 100, attempts: 1 });
              }
            });
          }
          if (courseItem.in_progress_list && Array.isArray(courseItem.in_progress_list)) {
            courseItem.in_progress_list.forEach((id: string | any) => {
              const targetId = typeof id === 'string' ? id : id.contentId;
              if (targetId) {
                const existing = transformedStatus.find(s => s.contentId === targetId);
                const statusVal = typeof id === 'string' ? 1 : (id.status || 1);
                // CLEANUP: Remove hardcoded 50% fallback for in-progress items
                const percentage = typeof id === 'string' ? 0 : (id.completionPercentage || 0);
                
                if (existing) {
                  existing.status = Math.max(existing.status, statusVal);
                  existing.completionPercentage = Math.max(existing.completionPercentage, percentage);
                } else {
                  transformedStatus.push({ 
                    contentId: targetId, 
                    status: statusVal, 
                    completionPercentage: percentage,
                    attempts: 1
                  });
                }
              }
            });
          }
        });
      }
      // Recursively process nested data if present
      if (userItem.data && Array.isArray(userItem.data)) {
        userItem.data.forEach(processUserItem);
      }
    };

    rawData.forEach(processUserItem);

    // Transformed status logging removed to reduce console noise
    return transformedStatus;
  } catch (error) {
    console.error(`Error fetching subtopic status:`, error);
    throw error;
  }
};

export const compositeSearch = async (
  query: string,
  category: string = "Course"
): Promise<any> => {
  const apiUrl = API_ENDPOINTS.compositeSearch;
  const body = {
    request: {
      filters: {
        status: ["Live"],
        primaryCategory: [category],
      },
      query: query,
      limit: 10,
    },
  };

  try {
    const response = await post(apiUrl, body);
    return response?.data;
  } catch (error) {
    console.error("Error in compositeSearch:", error);
    throw error;
  }
};

export const updateContentStatus = async (params: {
  userId: string;
  courseId: string;
  contentId: string;
  status: number;
  completionPercentage: number;
  moduleId?: string;
  score?: number;
  attempts?: number;
}): Promise<any> => {
  const primaryUrl = API_ENDPOINTS.contentCourseStatusUpdate;
  const academicYearId = localStorage.getItem("academicYearId") || "";
  const tenantId = localStorage.getItem("tenantId") || "";
  
  const headers = {
    academicyearid: academicYearId,
    tenantid: tenantId,
  };

  const statusString = params.status === 2 ? 'completed' : 'in-progress';
  
  const payload: any = {
    userId: params.userId,
    courseId: params.courseId, 
    contentId: params.contentId,
    unitId: params.moduleId || params.contentId,
    status: statusString,
    completionPercentage: params.completionPercentage,
  };

  if (params.score !== undefined) {
    payload.score = params.score;
  }

  if (params.attempts !== undefined) {
    payload.attempts = params.attempts;
  }

  try {
    const response = await post(primaryUrl, payload, headers);
    const respData = response?.data;
    
    // Some backends return 200 OK but with status: "failed" in the body
    if (respData?.params?.status === 'failed') {
      console.warn('[TRACKING UPDATE] Backend reported failure:', respData?.params?.errmsg);
      throw new Error(respData?.params?.errmsg || 'Update failed');
    }
    
    return respData;
  } catch (error: any) {
    const statusCode = error?.response?.status;
    const errorBody = error?.response?.data;
    
    // If update fails, try to create enrollment/status first
    if (statusCode === 404 || statusCode === 405 || statusCode === 400 || (error.message && error.message.includes('already enrolled'))) {
      try {
        const createUrl = API_ENDPOINTS.userCertStatusCreate;
        const createPayload = { 
          userId: params.userId, 
          courseId: params.courseId || params.contentId 
        };
        const createResp = await post(createUrl, createPayload, headers);
        
        // After create (or if it failed with "already enrolled"), try update again with PUT
        const putResp = await put(primaryUrl, payload, headers);
        return putResp?.data;
      } catch (e) {
        console.error('[TRACKING UPDATE] Fallback chain failed:', e);
        return null;
      }
    }
    throw error;
  }
};

export const syncContentProgressTelemetry = async (params: {
  userId: string;
  courseId: string;
  contentId: string;
  unitId?: string;
  percentage: number;
  status: string;
  mimeType?: string;
  contentType?: string;
  duration?: number;
}): Promise<any> => {
  const apiUrl = API_ENDPOINTS.contentCreate;
  const tenantId = localStorage.getItem("tenantId") || "";
  
  const headers = {
    tenantid: tenantId,
  };

  const progress = params.percentage / 100;
  
  const payload = {
    userId: params.userId,
    contentId: params.contentId,
    courseId: params.courseId,
    unitId: params.unitId || params.contentId,
    contentType: params.contentType || "YOUTUBE_X_VIDEO",
    contentMime: params.mimeType || "video/x-youtube",
    lastAccessOn: new Date().toISOString(),
    detailsObject: [
      {
        eid: "START",
        edata: { type: "content", mode: "play", pageid: "", duration: 0 },
        identifier: params.contentId,
        contentType: "v1"
      },
      {
        eid: "END",
        edata: {
          type: "content",
          mode: "play",
          pageid: "sunbird-player-Endpage",
          summary: [
            { progress: progress },
            { totallength: params.duration || 0 }
          ],
          duration: 0
        },
        identifier: params.contentId,
        contentType: "v1"
      }
    ]
  };

  try {
    const response = await post(apiUrl, payload, headers);
    return response?.data;
  } catch (error) {
    console.error('Error syncing telemetry progress:', error);
    return null;
  }
};

export const updateUserProfile = async (
  userId: string,
  firstName: string,
  lastName?: string
): Promise<any> => {
  const apiUrl = `${API_ENDPOINTS.userUpdatePatch}/${userId}`;
  const body: any = { request: { userId, firstName } };
  if (lastName !== undefined) body.request.lastName = lastName;
  try {
    const response = await post(apiUrl, body);
    return response?.data;
  } catch (error) {
    console.error('Error updating user profile:', error);
    throw error;
  }
};

const SwadhaarService = {
  fetchSwadhaarLevelCourses,
  getCourseHierarchy,
  getCourseCertificateTemplateId,
  getQuestions,
  getUserCourseStatus,
  createCourseEnrollment,
  trackCourseClick,
  getContentCourseStatus,
  compositeSearch,
  updateContentStatus,
  updateUserProfile,
  syncContentProgressTelemetry,
};

export default SwadhaarService;
