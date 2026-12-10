import { API_ENDPOINTS } from '@/utils/API/APIEndpoints';
import { get, post, patch, deleteApi } from './RestClient';
import { getServiceHeaders } from '@/utils/API/serviceHeaders';
import { getCourseList, getCourseTranslations } from './CourseService';
import { getCohortLearnerIds } from './CohortService';
export interface PathwayItem {
  id: string;
  key: string;
  name: string;
  description?: string;
  display_order?: number;
  is_active: boolean;
  tags?: Array<{ id: string; name: string }>;
  total_items?: number;
  video_count?: number;
  resource_count?: number;
  created_at?: string;
  [key: string]: any;
}

export interface PathwayListPayload {
  isActive?: boolean;
  limit?: number;
  offset?: number;
  filters?: Record<string, any>;
}

/** The pathway endpoints answer with `result`; the list is under `pathways`, `items` or the result itself */
const readPathwayList = (res: any): { pathways: PathwayItem[]; count: number } => {
  const result = res?.result ?? res;
  const list: any[] = Array.isArray(result)
    ? result
    : result?.pathways || result?.items || result?.data || result?.rows ||
      (Object.values(result || {}).find(Array.isArray) as any[] | undefined) || [];
  const count = Number(result?.totalCount ?? result?.count ?? result?.total ?? list.length) || list.length;
  return { pathways: list, count };
};

export const getPathwayList = async (
  payload: PathwayListPayload = {}
): Promise<{ pathways: PathwayItem[]; count: number }> => {
  try {
    const body = { isActive: true, limit: 50, offset: 0, filters: {}, ...payload };
    const response = await post(API_ENDPOINTS.pathwayList, body, getServiceHeaders());
    return readPathwayList(response?.data);
  } catch (error) {
    console.error('Error in PathwayService.getPathwayList:', error);
    throw error;
  }
};

export const getPathwayById = async (id: string): Promise<PathwayItem | null> => {
  try {
    const response = await get(API_ENDPOINTS.pathwayById(id), getServiceHeaders());
    const result = response?.data?.result;
    return result?.pathway ?? result ?? null;
  } catch (error) {
    console.error(`Error in PathwayService.getPathwayById for ${id}:`, error);
    throw error;
  }
};

export const createPathway = async (payload: Partial<PathwayItem>): Promise<any> => {
  try {
    const response = await post(API_ENDPOINTS.pathwayCreate, payload, getServiceHeaders());
    return response?.data;
  } catch (error) {
    console.error('Error in PathwayService.createPathway:', error);
    throw error;
  }
};

export const updatePathway = async (id: string, payload: Partial<PathwayItem>): Promise<any> => {
  try {
    const response = await patch(API_ENDPOINTS.pathwayUpdate(id), payload, getServiceHeaders());
    return response?.data;
  } catch (error) {
    console.error(`Error in PathwayService.updatePathway for ${id}:`, error);
    throw error;
  }
};

/**
 * POST /user/v1/pathway/order/structure. `id` is a pathway id (not a course id). The service rejects (409) any
 * order number held by a pathway that is not in the payload, so send every pathway whose position changes,
 * normally the full list in its new order.
 */
export const updatePathwayOrderStructure = async (
  orders: Array<{ id: string; order: number }>
): Promise<any> => {
  try {
    const response = await post(API_ENDPOINTS.pathwayOrderStructure, { orders }, getServiceHeaders());
    return response?.data;
  } catch (error) {
    console.error('Error in PathwayService.updatePathwayOrderStructure:', error);
    throw error;
  }
};

export const assignPathwayToUser = async (
  userId: string,
  pathwayId: string,
  userGoal = ''
): Promise<any> => {
  try {
    const adminId = (typeof window !== 'undefined' ? localStorage.getItem('userId') : null) || undefined;
    const response = await post(
      API_ENDPOINTS.pathwayAssign,
      { userId, pathwayId, userGoal, created_by: adminId, updated_by: adminId },
      getServiceHeaders()
    );
    return response?.data;
  } catch (error) {
    console.error('Error in PathwayService.assignPathwayToUser:', error);
    throw error;
  }
};

/** Enrol one learner in courses: POST /lms-service/v1/enrollments { learnerId, courseId: [ids] } */
export const enrolLearnerInCourses = async (learnerId: string, courseIds: string[]): Promise<any> => {
  try {
    const response = await post(
      API_ENDPOINTS.lmsEnrollmentCreate,
      { learnerId, courseId: courseIds },
      getServiceHeaders()
    );
    return response?.data;
  } catch (error) {
    console.error('Error in PathwayService.enrolLearnerInCourses:', error);
    throw error;
  }
};

/** Ids of the courses linked to a path through params.pathwayId (see setCoursePathway) */
export const getPathwayCourseIds = async (pathwayId: string): Promise<string[]> => {
  const { content } = await getCourseList({ limit: 100 });
  return content.filter((course) => course.params?.pathwayId === pathwayId).map((course) => course.identifier);
};

/**
 * The ids of every language version (Hindi, Marathi ...) of the given courses, the courses themselves included.
 * For enrolling, only PUBLISHED versions are added (an unpublished copy still holds the original's text and is
 * enrolled when it is published, see syncLanguageVersions); withdrawing passes publishedOnly = false.
 * A course with no versions, or one whose versions cannot be read, stays as it is.
 */
export const withLanguageVersions = async (courseIds: string[], publishedOnly = true): Promise<string[]> => {
  const all = new Set(courseIds);
  await Promise.all(
    courseIds.map(async (id) => {
      try {
        (await getCourseTranslations(id)).forEach((v) => {
          if (v.courseId && (!publishedOnly || v.status === 'published')) all.add(v.courseId);
        });
      } catch {
        /* no versions to add */
      }
    })
  );
  return Array.from(all);
};

/**
 * The courses that count as steps of a path: one per translation group. The Hindi and Marathi versions carry the
 * path's params (so the learner app lists them in the path) but are not extra steps. The original course is kept,
 * else the first version found.
 */
export const pathStepCourses = <T extends { identifier: string; [key: string]: any }>(courses: T[]): T[] => {
  const keep = new Map<string, T>();
  courses.forEach((c) => {
    const group = c.translationGroupId as string | undefined;
    if (!group) return;
    const current = keep.get(group);
    if (!current || (current.sourceCourseId && !c.sourceCourseId)) keep.set(group, c);
  });
  return courses.filter((c) => !c.translationGroupId || keep.get(c.translationGroupId as string) === c);
};

/** The path and group settings a language version takes over from its original course */
const VERSION_PARAM_KEYS = ['pathwayId', 'pathwayStep', 'pathwayName', 'certificateTemplateId', 'cohortId'];

const hasPathOrEnrolment = (params: Record<string, any>): boolean =>
  Boolean(params.pathwayId || params.cohortId || params.enrolledCohortIds?.length || params.enrolledUserIds?.length);

const unionOf = (lists: Array<string[] | undefined>): string[] =>
  Array.from(new Set(lists.flatMap((l) => l || []).filter(Boolean)));

/**
 * Keeps a course's language versions (Hindi, Marathi ...) in step with it:
 *  1. each version takes over the path (pathwayId, step, name, certificate template) and the group of the original,
 *     and all versions share the same enrolled groups and users, so the learner app lists them like the original;
 *  2. every learner enrolled in one version is enrolled in the other versions that are PUBLISHED, so the language
 *     picker offers it. An unpublished version is not enrolled until it is published (call this again then).
 * `sourceCourseId` names the course whose settings the others copy, even when it has none (the learning path builder
 * passes the step course, so a course taken out of the path takes its versions out too). Without it the original
 * course is used when it has a path or group, and nothing is copied otherwise.
 * Learners withdrawn from a course are not enrolled again (only active enrollments are read). Returns the counts.
 */
export const syncLanguageVersions = async (
  courseId: string,
  sourceCourseId?: string
): Promise<{ enrolled: number; failed: number }> => {
  const versions = await getCourseTranslations(courseId);
  if (versions.length < 2) return { enrolled: 0, failed: 0 };
  const headers = getServiceHeaders();
  const details = await Promise.all(
    versions.map(async (v) => {
      const current = await get(`${API_ENDPOINTS.lmsCourses}/${v.courseId}`, headers);
      return { version: v, params: (current?.data?.result?.params || {}) as Record<string, any> };
    })
  );
  const base = sourceCourseId
    ? details.find((d) => d.version.courseId === sourceCourseId)
    : details.find((d) => !d.version.sourceCourseId && hasPathOrEnrolment(d.params));
  const enrolledCohortIds = unionOf(details.map((d) => d.params.enrolledCohortIds));
  const enrolledUserIds = unionOf(details.map((d) => d.params.enrolledUserIds));

  if (base) {
    await Promise.all(
      details
        .filter((d) => d.version.courseId !== base.version.courseId)
        .map((d) =>
          withCourseLock(d.version.courseId, async () => {
            const courseUrl = `${API_ENDPOINTS.lmsCourses}/${d.version.courseId}`;
            const current = await get(courseUrl, headers);
            const params: Record<string, any> = { ...(current?.data?.result?.params || {}) };
            VERSION_PARAM_KEYS.forEach((key) => {
              if (base.params[key] === undefined || base.params[key] === null) delete params[key];
              else params[key] = base.params[key];
            });
            params.enrolledCohortIds = enrolledCohortIds;
            params.enrolledUserIds = enrolledUserIds;
            await patch(courseUrl, { params, ...statusOf(current) }, headers);
          })
        )
    );
  }

  // Enrolments: everyone enrolled in any version gets the published versions too
  const learnersByVersion = await Promise.all(versions.map((v) => getCourseLearnerIds(v.courseId)));
  const everyone = new Set(learnersByVersion.flat());
  const missingByLearner = new Map<string, string[]>();
  versions.forEach((v, index) => {
    if (v.status !== 'published') return;
    const have = new Set(learnersByVersion[index]);
    everyone.forEach((learnerId) => {
      if (!have.has(learnerId)) missingByLearner.set(learnerId, [...(missingByLearner.get(learnerId) || []), v.courseId]);
    });
  });
  let enrolled = 0;
  let failed = 0;
  const queue = Array.from(missingByLearner.entries());
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await enrolLearnerInCourses(next[0], next[1]);
        enrolled += 1;
      } catch {
        failed += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, queue.length) }, worker));
  return { enrolled, failed };
};

/**
 * A PATCH of a course's params must carry its current status back, otherwise the LMS can reset a published course
 * to unpublished and the admin has to publish it again.
 */
const statusOf = (current: any): { status?: string } => {
  const status = current?.data?.result?.status;
  return status ? { status } : {};
};

/** Groups and individual users already enrolled in a path (recorded on its courses' params) */
export const getPathwayEnrolled = async (pathwayId: string): Promise<{ groupIds: string[]; userIds: string[] }> => {
  const { content } = await getCourseList({ limit: 100 });
  const headers = getServiceHeaders();
  // The search results can lag behind a removal done from a group's page, so each course of the path is read again
  // and its saved params are used
  const params = await Promise.all(
    content
      .filter((course) => course.params?.pathwayId === pathwayId)
      .map(async (course) => {
        try {
          const current = await get(`${API_ENDPOINTS.lmsCourses}/${course.identifier}`, headers);
          return current?.data?.result?.params || course.params || {};
        } catch {
          return course.params || {};
        }
      })
  );
  const groupIds = new Set<string>();
  const userIds = new Set<string>();
  params.forEach((p: Record<string, any>) => {
    [p.cohortId, ...(p.enrolledCohortIds || [])].forEach((id) => id && groupIds.add(id));
    (p.enrolledUserIds || []).forEach((id: string) => userIds.add(id));
  });
  return { groupIds: Array.from(groupIds), userIds: Array.from(userIds) };
};

/**
 * The LMS replaces a course's `params` as a whole, so every update reads the course and writes it back. Two updates to
 * the same course that overlap (saving a path, then enrolling a group at once) would each start from the same old
 * params and the second write would drop the first one's change. Updates to one course run one after another here,
 * each reading the params the previous one left.
 */
const courseQueues = new Map<string, Promise<unknown>>();
const withCourseLock = <T,>(courseId: string, task: () => Promise<T>): Promise<T> => {
  const run = (courseQueues.get(courseId) || Promise.resolve()).then(task);
  const tail = run.catch(() => undefined);
  courseQueues.set(courseId, tail);
  // Forget the course once its queue is empty so the map does not grow
  tail.then(() => {
    if (courseQueues.get(courseId) === tail) courseQueues.delete(courseId);
  });
  return run;
};

/**
 * Puts a course in a learning path (or takes it out with `null`) through the course's `params.pathwayId`:
 * PATCH /lms-service/v1/courses/:courseId (no userId query). The service replaces `params` as a whole, so the course is read first
 * and its other params are sent back with pathwayId added or removed. The path's selected certificate template is stored
 * alongside it as `params.certificateTemplateId`, and its position in the path as `params.pathwayStep` (both removed
 * with the course). The path's name is saved as `params.pathwayName` for the learner's list of paths.
 */
export const setCoursePathway = async (
  courseId: string,
  pathwayId: string | null,
  certificateTemplateId?: string,
  step?: number,
  pathwayName?: string
): Promise<void> => {
  try {
    await withCourseLock(courseId, async () => {
      const headers = getServiceHeaders();
      const courseUrl = `${API_ENDPOINTS.lmsCourses}/${courseId}`;
      const current = await get(courseUrl, headers);
      const {
        pathwayId: currentPathwayId,
        pathwayStep: currentStep,
        pathwayName: currentName,
        certificateTemplateId: currentTemplateId,
        ...otherParams
      } = current?.data?.result?.params || {};
      const nextTemplateId = pathwayId ? certificateTemplateId || undefined : undefined;
      // The course's position in the path (1 = first), saved so the learner lists the courses in the path's order
      const nextStep = pathwayId && step ? step : undefined;
      // The path's name, saved so the learner lists the path by name without asking the pathway service
      const nextName = pathwayId ? pathwayName || undefined : undefined;
      if (
        (currentPathwayId || null) === pathwayId &&
        (currentTemplateId || undefined) === nextTemplateId &&
        (currentStep || undefined) === nextStep &&
        (currentName || undefined) === nextName
      ) {
        return;
      }

      const params: Record<string, any> = { ...otherParams };
      if (pathwayId) params.pathwayId = pathwayId;
      if (nextStep) params.pathwayStep = nextStep;
      if (nextName) params.pathwayName = nextName;
      if (nextTemplateId) params.certificateTemplateId = nextTemplateId;
      await patch(courseUrl, { params, ...statusOf(current) }, headers);
    });
  } catch (error) {
    console.error(`Error in PathwayService.setCoursePathway for ${courseId}:`, error);
    throw error;
  }
};
/**
 * The groups and users enrolled in a path, read from the saved params of the given courses (enrolledCohortIds and
 * enrolledUserIds only; params.cohortId is the course's creation group, not an enrolment).
 */
export const getEnrolleesOfCourses = async (
  courseIds: string[]
): Promise<{ groupIds: string[]; userIds: string[] }> => {
  const headers = getServiceHeaders();
  const groupIds = new Set<string>();
  const userIds = new Set<string>();
  await Promise.all(
    courseIds.map(async (courseId) => {
      const current = await get(`${API_ENDPOINTS.lmsCourses}/${courseId}`, headers);
      const params = current?.data?.result?.params || {};
      (params.enrolledCohortIds || []).forEach((id: string) => id && groupIds.add(id));
      (params.enrolledUserIds || []).forEach((id: string) => id && userIds.add(id));
    })
  );
  return { groupIds: Array.from(groupIds), userIds: Array.from(userIds) };
};
/**
 * Records the groups enrolled in a path as `params.enrolledCohortIds` on each of the path's courses (the backend has no
 * group link on a pathway). PATCH replaces `params` as a whole, so each course is read first and the ids are merged.
 */
export const addPathwayCohorts = async (courseIds: string[], cohortIds: string[]): Promise<void> => {
  const headers = getServiceHeaders();
  await Promise.all(
    courseIds.map(async (courseId) => {
      return withCourseLock(courseId, async () => {
        const courseUrl = `${API_ENDPOINTS.lmsCourses}/${courseId}`;
        const current = await get(courseUrl, headers);
        const params = current?.data?.result?.params || {};
        const merged = Array.from(new Set([...(params.enrolledCohortIds || []), ...cohortIds]));
        await patch(courseUrl, { params: { ...params, enrolledCohortIds: merged }, ...statusOf(current) }, headers);
      });
    })
  );
};

/**
 * Records the individual users assigned to a path as `params.enrolledUserIds` on each of the path's courses, the way
 * addPathwayCohorts records groups, so the builder and the list can show them again (pathway/assign has no read API).
 */
export const addPathwayUsers = async (courseIds: string[], userIds: string[]): Promise<void> => {
  const headers = getServiceHeaders();
  await Promise.all(
    courseIds.map(async (courseId) => {
      return withCourseLock(courseId, async () => {
        const courseUrl = `${API_ENDPOINTS.lmsCourses}/${courseId}`;
        const current = await get(courseUrl, headers);
        const params = current?.data?.result?.params || {};
        const merged = Array.from(new Set([...(params.enrolledUserIds || []), ...userIds]));
        await patch(courseUrl, { params: { ...params, enrolledUserIds: merged }, ...statusOf(current) }, headers);
      });
    })
  );
};

/**
 * Links a group to the courses of a learning path: PATCH /lms-service/v1/courses/:courseId with params.cohortId
 * (a course holds one cohortId, so it moves from any group it was linked to). The service takes `params` as a whole,
 * so each course is read first and its other params are sent back. The group is also added to
 * `params.enrolledCohortIds`, which the learning path list reads.
 */
export const assignCohortToCourses = async (courseIds: string[], cohortId: string): Promise<void> => {
  const headers = getServiceHeaders();
  await Promise.all(
    courseIds.map(async (courseId) => {
      return withCourseLock(courseId, async () => {
        const courseUrl = `${API_ENDPOINTS.lmsCourses}/${courseId}`;
        const current = await get(courseUrl, headers);
        const params = current?.data?.result?.params || {};
        const enrolled = Array.from(new Set([...(params.enrolledCohortIds || []), cohortId]));
        await patch(courseUrl, { params: { ...params, cohortId, enrolledCohortIds: enrolled }, ...statusOf(current) }, headers);
      });
    })
  );
};

/**
 * Enrols one learner in every active course of the group:
 * POST /lms-service/v1/enrollments/cohort?userId=<admin> { learnerId, cohortId }
 */
export const enrolLearnerInCohortCourses = async (learnerId: string, cohortId: string): Promise<any> => {
  const adminId = (typeof window !== 'undefined' ? localStorage.getItem('userId') : null) || '';
  const response = await post(API_ENDPOINTS.lmsEnrollCohort(adminId), { learnerId, cohortId }, getServiceHeaders());
  return response?.data;
};

/** Learning paths linked to a group: the paths of the courses whose params.cohortId (or enrolledCohortIds) holds this group */
export const getCohortLearningPaths = async (cohortId: string): Promise<Array<{ id: string; name: string }>> => {
  // The courses are filtered here (not by the search's cohortId filter) so a course also counts when the group is
  // only in its enrolledCohortIds
  const { content: all } = await getCourseList({ limit: 100 });
  const content = all.filter(
    (c) => c.params?.cohortId === cohortId || (c.params?.enrolledCohortIds || []).includes(cohortId)
  );
  const pathIds = Array.from(new Set(content.map((c) => c.params?.pathwayId).filter(Boolean) as string[]));
  const { pathways } = await getPathwayList({ limit: 100 }).catch(() => ({ pathways: [] as PathwayItem[] }));
  const withoutPath = content.filter((c) => !c.params?.pathwayId).map((c) => ({ id: c.identifier, name: c.title }));
  return [
    ...pathIds.map((id) => ({ id, name: pathways.find((p) => p.id === id)?.name || 'Learning path' })),
    ...withoutPath,
  ];
};

/**
 * Paths and courses assigned to individual members of a group (params.enrolledUserIds), apart from those the whole
 * group has. One entry per path (or per course that is in no path), with the members it was assigned to.
 */
export const getMemberIndividualEnrolments = async (
  cohortId: string,
  memberUserIds: string[]
): Promise<Array<{ id: string; name: string; isPath: boolean; userIds: string[] }>> => {
  if (memberUserIds.length === 0) return [];
  const members = new Set(memberUserIds);
  const { content } = await getCourseList({ limit: 100 });
  // The path or course already shown on the group's own card is left out
  const forGroup = (c: any) => c.params?.cohortId === cohortId || (c.params?.enrolledCohortIds || []).includes(cohortId);
  const groups = new Map<string, { id: string; name: string; isPath: boolean; userIds: Set<string> }>();
  content.forEach((c: any) => {
    const assigned: string[] = (c.params?.enrolledUserIds || []).filter((id: string) => members.has(id));
    if (assigned.length === 0 || forGroup(c)) return;
    const pathId: string | undefined = c.params?.pathwayId;
    const key = pathId || c.identifier;
    const entry = groups.get(key) || {
      id: key,
      name: pathId ? c.params?.pathwayName || '' : c.title,
      isPath: Boolean(pathId),
      userIds: new Set<string>(),
    };
    assigned.forEach((id) => entry.userIds.add(id));
    groups.set(key, entry);
  });
  const { pathways } = await getPathwayList({ limit: 100 }).catch(() => ({ pathways: [] as PathwayItem[] }));
  return Array.from(groups.values()).map((g) => ({
    id: g.id,
    name: (g.isPath && (pathways.find((p) => p.id === g.id)?.name || g.name)) || g.name || 'Learning path',
    isPath: g.isPath,
    userIds: Array.from(g.userIds),
  }));
};

/**
 * The learning path a course belongs to (through params.pathwayId): its name and the course's step in it.
 * The step is the course's place among the path's courses in their LMS order.
 */
export const getCoursePathway = async (
  courseId: string
): Promise<{ id: string; name: string; step: number; total: number } | null> => {
  const { content } = await getCourseList({ limit: 100 });
  const course = content.find((c) => c.identifier === courseId);
  const pathwayId = course?.params?.pathwayId;
  if (!pathwayId) return null;
  const inPath = content.filter((c) => c.params?.pathwayId === pathwayId);
  const pathway = await getPathwayById(pathwayId).catch(() => null);
  return {
    id: pathwayId,
    name: pathway?.name || 'Learning path',
    step: inPath.findIndex((c) => c.identifier === courseId) + 1,
    total: inPath.length,
  };
};


/**
 * Withdraws learners from courses: POST /lms-service/v1/enrollments/withdraw { learnerIds, courseIds }. The LMS archives
 * the enrollments, so the courses leave the learner's list; progress is kept and comes back if they are enrolled again.
 */
export const withdrawLearnersFromCourses = async (learnerIds: string[], courseIds: string[]): Promise<number> => {
  if (learnerIds.length === 0 || courseIds.length === 0) return 0;
  const response = await post(API_ENDPOINTS.lmsEnrollmentWithdraw, { learnerIds, courseIds }, getServiceHeaders());
  const result = response?.data?.result ?? response?.data;
  return Number(result?.withdrawnCount) || 0;
};

interface PathCourse {
  identifier: string;
  params?: Record<string, any>;
}

/** The courses behind an entry of a group's Learning Paths card: a path's courses, or a single course not in a path */
const coursesForPathOrCourse = async (id: string): Promise<PathCourse[]> => {
  const { content } = await getCourseList({ limit: 100 });
  const inPath = content.filter((c) => c.params?.pathwayId === id);
 if (inPath.length) return inPath;
  // A single course: its language versions go with it
  const ids = new Set(await withLanguageVersions([id], false));
  return content.filter((c) => ids.has(c.identifier));
};

/** Rewrites one course's params (read first, since PATCH replaces params as a whole) */
const patchCourseParams = async (courseId: string, change: (params: Record<string, any>) => Record<string, any>) => {
  const headers = getServiceHeaders();
  const courseUrl = `${API_ENDPOINTS.lmsCourses}/${courseId}`;
  const current = await get(courseUrl, headers);
  const params = current?.data?.result?.params || {};
  await patch(courseUrl, { params: change({ ...params }), ...statusOf(current) }, headers);
};

/**
 * Learners who still get the courses another way once `removed` is taken off: assigned to them individually, or as
 * a learner of another group still enrolled in the courses. They are not withdrawn.
 */
const learnersStillCovered = async (
  courses: PathCourse[],
  removed: { cohortId?: string; userId?: string }
): Promise<Set<string>> => {
  const userIds = new Set<string>();
  const groupIds = new Set<string>();
  courses.forEach((c) => {
    (c.params?.enrolledUserIds || []).forEach((id: string) => id !== removed.userId && userIds.add(id));
    [c.params?.cohortId, ...(c.params?.enrolledCohortIds || [])].forEach(
      (id: string | undefined) => id && id !== removed.cohortId && groupIds.add(id)
    );
  });
  const groupLearners = await Promise.all(
    Array.from(groupIds).map((id) => getCohortLearnerIds(id).catch(() => [] as string[]))
  );
  groupLearners.flat().forEach((id) => userIds.add(id));
  return userIds;
};

/**
 * Takes a learning path (or a single course) away from a group: the group is removed from the courses' params
 * (cohortId and enrolledCohortIds, so new members are no longer enrolled), then the group's learners are withdrawn
 * from the courses, except those who still have them individually or through another group.
 * Returns how many learners were withdrawn.
 */
export const removePathFromCohort = async (pathOrCourseId: string, cohortId: string): Promise<number> => {
  const courses = await coursesForPathOrCourse(pathOrCourseId);
  if (courses.length === 0) return 0;
  await Promise.all(
    courses.map((c) =>
      patchCourseParams(c.identifier, (params) => {
        const { cohortId: linked, ...rest } = params;
        const next: Record<string, any> = {
          ...rest,
          enrolledCohortIds: (params.enrolledCohortIds || []).filter((id: string) => id !== cohortId),
        };
        if (linked && linked !== cohortId) next.cohortId = linked;
        return next;
      })
    )
  );
  const [learners, covered] = await Promise.all([
    getCohortLearnerIds(cohortId),
    learnersStillCovered(courses, { cohortId }),
  ]);
  const toWithdraw = learners.filter((id) => !covered.has(id));
  await withdrawLearnersFromCourses(toWithdraw, courses.map((c) => c.identifier));
  return toWithdraw.length;
};

/**
 * Takes a learning path away from one individually assigned user: the user is removed from the courses'
 * params.enrolledUserIds and withdrawn from the courses, unless a group they belong to still has the path.
 * Returns false when the user keeps the courses through a group.
 */
export const removePathFromUser = async (pathwayId: string, userId: string): Promise<boolean> => {
  const { content } = await getCourseList({ limit: 100 });
  const courses = content.filter((c) => c.params?.pathwayId === pathwayId);
  if (courses.length === 0) return true;
  await Promise.all(
    courses
      .filter((c) => (c.params?.enrolledUserIds || []).includes(userId))
      .map((c) =>
        patchCourseParams(c.identifier, (params) => ({
          ...params,
          enrolledUserIds: (params.enrolledUserIds || []).filter((id: string) => id !== userId),
        }))
      )
  );
  const covered = await learnersStillCovered(courses, { userId });
  if (covered.has(userId)) return false;
  await withdrawLearnersFromCourses([userId], courses.map((c) => c.identifier));
  return true;
};


const ENROLLMENT_PAGE_SIZE = 500;
const WITHDRAW_BATCH = 1000;

/** Learners with an active enrollment in a course: GET /lms-service/v1/enrollments?courseId=&status=published */
export const getCourseLearnerIds = async (courseId: string): Promise<string[]> => {
  const headers = getServiceHeaders();
  const ids = new Set<string>();
  for (let page = 1; page <= 100; page++) {
    const query = new URLSearchParams({
      courseId,
      status: 'published',
      page: String(page),
      limit: String(ENROLLMENT_PAGE_SIZE),
    });
    const response = await get(`${API_ENDPOINTS.lmsEnrollmentCreate}?${query.toString()}`, headers);
    const result = response?.data?.result ?? response?.data ?? {};
    const rows: any[] = result.enrollments || [];
    rows.forEach((row) => (row.userId || row.learnerId) && ids.add(row.userId || row.learnerId));
    if (rows.length < ENROLLMENT_PAGE_SIZE) break;
  }
  return Array.from(ids);
};

/** What deleting a course takes it away from, shown to the admin before confirming */
export interface CourseDeleteImpact {
  pathway: { id: string; name: string } | null;
  groupIds: string[];
  /** Individually assigned users recorded on the course */
  userIds: string[];
  /** Everyone enrolled now, through a path, a group or individually */
  learnerIds: string[];
}

export const getCourseDeleteImpact = async (courseId: string): Promise<CourseDeleteImpact> => {
  const current = await get(`${API_ENDPOINTS.lmsCourses}/${courseId}`, getServiceHeaders());
  const params = current?.data?.result?.params || {};
  const pathwayId: string | undefined = params.pathwayId;
  const [pathway, learnerIds] = await Promise.all([
    pathwayId ? getPathwayById(pathwayId).catch(() => null) : Promise.resolve(null),
    getCourseLearnerIds(courseId),
  ]);
  const groupIds = Array.from(
    new Set([params.cohortId, ...(params.enrolledCohortIds || [])].filter(Boolean) as string[])
  );
  return {
    pathway: pathwayId ? { id: pathwayId, name: pathway?.name || 'Learning path' } : null,
    groupIds,
    userIds: params.enrolledUserIds || [],
    learnerIds,
  };
};

/**
 * Deletes a course everywhere it is used:
 * 1. takes it out of its learning path and groups (params.pathwayId, certificateTemplateId, cohortId,
 *    enrolledCohortIds and enrolledUserIds are removed, so it no longer shows in the path or the groups and new
 *    group members are not enrolled in it);
 * 2. withdraws every enrolled learner, so it leaves their course list (POST enrollments/withdraw);
 * 3. deletes the course: DELETE /lms-service/v1/courses/:courseId (the LMS archives it with its sections and lessons).
 * The other courses of the path and the groups themselves are not changed.
 */
export const deleteCourseEverywhere = async (courseId: string, learnerIds?: string[]): Promise<void> => {
  const learners = learnerIds ?? (await getCourseLearnerIds(courseId));
  await patchCourseParams(courseId, (params) => {
    const {
      pathwayId: _pathwayId,
      certificateTemplateId: _templateId,
      cohortId: _cohortId,
      enrolledCohortIds: _groups,
      enrolledUserIds: _users,
      ...rest
    } = params;
    return rest;
  });
  for (let i = 0; i < learners.length; i += WITHDRAW_BATCH) {
    await withdrawLearnersFromCourses(learners.slice(i, i + WITHDRAW_BATCH), [courseId]);
  }
  const adminId = (typeof window !== 'undefined' ? localStorage.getItem('userId') : null) || '';
  const query = adminId ? `?userId=${encodeURIComponent(adminId)}` : '';
  await deleteApi(`${API_ENDPOINTS.lmsCourses}/${courseId}${query}`, undefined, getServiceHeaders());
};

/** Id of a pathway returned by create/update */
export const pathwayIdFromResponse = (res: any): string =>
  res?.result?.id || res?.result?.pathway?.id || res?.result?.pathwayId || res?.id || '';
