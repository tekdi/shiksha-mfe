import { post } from '@shared-lib';
import { joinUserName } from '@learner/utils/userName';
import { orgRoleDisplayName } from '@learner/utils/swadhaarRoles';
import { Trainer, CourseProgress, AlertFeedback } from '../types';
import axios from 'axios';
import {
  fetchSwadhaarUserCourseProgress,
  fetchCohortCourses,
  type SwadhaarUserCourseProgress,
} from '@learner/utils/API/SwadhaarService';
import {
  SWADHAAR_BASE_URL,
  SWADHAAR_ACADEMIC_YEAR_ID,
  SWADHAAR_ORGANISATION_ID,
  SWADHAAR_TENANT_ID,
} from '@learner/utils/API/SwadhaarAuthService';

// Users, cohorts and cohort members live in the Swadhaar user service, behind the
// Swadhaar middleware. The shared NEXT_PUBLIC_MIDDLEWARE_URL points at another
// tenant's backend, where Swadhaar cohorts "do not exist for this year".
const USER_SERVICE_URL = `${SWADHAAR_BASE_URL}/user/v1`;
// Content and tracking calls (composite search, hierarchy, tracking) are not yet
// exposed by the Swadhaar middleware, so they still use the shared backend.
const BASE_URL = process.env.NEXT_PUBLIC_MIDDLEWARE_URL || 'https://interface.tekdinext.com/interface/v1';

/** The CFL dashboard is Swadhaar-only, so fall back to Swadhaar's tenant, never another tenant's. */
const resolveTenantId = (...candidates: (string | undefined)[]) =>
  candidates.find(Boolean) || SWADHAAR_TENANT_ID;
/** Swadhaar cohorts are created under Swadhaar's academic year. */
const resolveAcademicYearId = (...candidates: (string | undefined)[]) =>
  candidates.find(Boolean) || SWADHAAR_ACADEMIC_YEAR_ID;

/** Reviewer scope from the user service (Task 17): the groups the caller reviews and their Learners */
export interface ReviewerScope {
  all: boolean;
  groups: { cohortId: string; name: string; depth: number; learnerUserIds: string[] }[];
  userIds: string[];
}

/** GET user/v1/hierarchy/my-scope; the user is taken from the token */
export const getMyReviewerScope = async (): Promise<ReviewerScope> => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
  const tenantId = resolveTenantId(typeof window !== 'undefined' ? localStorage.getItem('tenantId') || undefined : undefined);
  const response = await axios.get(`${USER_SERVICE_URL}/hierarchy/my-scope`, {
    headers: { tenantid: tenantId, Authorization: `Bearer ${token}` },
  });
  const result = response?.data?.result;
  return {
    all: !!result?.all,
    groups: Array.isArray(result?.groups) ? result.groups : [],
    userIds: Array.isArray(result?.userIds) ? result.userIds : [],
  };
};

/**
 * The given groups that still exist and are active (cohort/search). null when that cannot be told
 * (the call failed or returned nothing), so the caller keeps every group.
 */
const getLiveCohortIds = async (cohortIds: string[]): Promise<Set<string> | null> => {
  if (cohortIds.length === 0) return null;
  try {
    const token = localStorage.getItem('token') || '';
    const tenantId = resolveTenantId(localStorage.getItem('tenantId') || undefined);
    const headers: Record<string, string> = {
      academicyearid: resolveAcademicYearId(localStorage.getItem('academicYearId') || undefined),
      tenantid: tenantId,
      organisationid: SWADHAAR_ORGANISATION_ID,
      accept: 'application/json, text/plain, */*',
      authorization: `Bearer ${token}`,
    };
    const response = await post(
      `${USER_SERVICE_URL}/cohort/search`,
      { limit: 0, offset: 0, filters: { tenantId, cohortId: cohortIds } },
      headers
    );
    const data = response?.data?.data || response?.data || response;
    const found: any[] =
      data?.result?.results?.cohortDetails || data?.cohortDetails || data?.result?.cohortDetails || [];
    if (found.length === 0) return null;
    return new Set(
      found
        .filter((c: any) => !['archived', 'inactive', 'deleted'].includes(String(c.status || '').toLowerCase()))
        .map((c: any) => c.cohortId || c.id)
    );
  } catch (e) {
    console.warn('Could not check the reviewer groups:', e);
    return null;
  }
};

/**
 * Task 76: the team of a Reviewer = the Learners of the groups they review (my-scope), as the same
 * cards the CFL dashboard shows (LMS course progress, profile photo). Nobody outside the scope.
 */
/** A group the signed-in Reviewer reviews, with its learners and (when no learner is enrolled yet) its path courses */
export interface ReviewedGroup {
  cohortId: string;
  name: string;
  /** The group's Learners shown on the dashboard */
  learnerIds: string[];
  /** Path courses found for a group none of whose learners is enrolled in a path course of it */
  extraCourses: any[];
}

export interface ReviewerTeam {
  learners: Trainer[];
  groups: ReviewedGroup[];
}

export const reviewerLearnerList = async (knownScope?: ReviewerScope) => (await reviewerTeam(knownScope)).learners;

/** The Reviewer's team and the groups it comes from (each group keeps its own learners and paths) */
export const reviewerTeam = async (knownScope?: ReviewerScope): Promise<ReviewerTeam> => {
  const fullScope = knownScope || (await getMyReviewerScope());
  // my-scope also lists groups further down the chain (depth 2+: groups reviewed by this Reviewer's own Learners).
  // The team is the Learners of the groups the Reviewer reviews directly, the lowest depth.
  const directDepth = Math.min(...fullScope.groups.map((g) => g.depth ?? 1));
  const candidateGroups = fullScope.groups.filter((g) => (g.depth ?? 1) === directDepth);
  // my-scope can still list a group that was deleted, so each group is checked before its Learners are shown
  const liveIds = await getLiveCohortIds(candidateGroups.map((g) => g.cohortId));
  const directGroups = liveIds ? candidateGroups.filter((g) => liveIds.has(g.cohortId)) : candidateGroups;
  const scope: ReviewerScope = {
    ...fullScope,
    groups: directGroups,
    userIds: Array.from(new Set(directGroups.flatMap((g) => g.learnerUserIds || []))),
  };
  const groupIds = scope.groups.map((g) => g.cohortId);
  if (groupIds.length === 0 || scope.userIds.length === 0) return { learners: [], groups: [] };

  const token = localStorage.getItem('token') || '';
  const tenantId = resolveTenantId(localStorage.getItem('tenantId') || undefined);
  const academicYearId = resolveAcademicYearId(localStorage.getItem('academicYearId') || undefined);
  const headers: Record<string, string> = {
    academicyearid: academicYearId,
    tenantid: tenantId,
    organisationid: SWADHAAR_ORGANISATION_ID,
    accept: 'application/json, text/plain, */*',
    authorization: `Bearer ${token}`,
  };
  const response = await post(
    `${USER_SERVICE_URL}/cohortmember/list`,
    { limit: 0, offset: 0, filters: { cohortId: groupIds, status: ['active'] } },
    headers
  );
  const data = response?.data?.data || response?.data;
  const members: any[] = data?.result?.userDetails || [];

  // Only the Learners of the groups the Reviewer reviews, each once (a Learner can be in two of those groups).
  // The scope's userIds can be wider than the groups, so the groups' own learner lists decide when the server
  // sends them; a member row from another group (the list filter not applied) or the Reviewer themself is left out.
  const groupLearnerIds = new Set(scope.groups.flatMap((g) => g.learnerUserIds || []));
  const allowed = groupLearnerIds.size > 0 ? groupLearnerIds : new Set(scope.userIds);
  const selfId = localStorage.getItem('userId');
  const reviewedGroups = new Set(groupIds);
  const seen = new Set<string>();
  const learners = members.filter((u: any) => {
    if (!allowed.has(u.userId) || u.userId === selfId || seen.has(u.userId)) return false;
    if (u.cohortId && !reviewedGroups.has(u.cohortId)) return false;
    seen.add(u.userId);
    return true;
  });

  const cards = await buildTrainerCards(learners, token, tenantId, academicYearId);
  const shownIds = new Set(cards.map((c) => c.id));
  const groups: ReviewedGroup[] = await Promise.all(
    scope.groups.map(async (g) => {
      const learnerIds = (g.learnerUserIds || []).filter((id) => shownIds.has(id) && id !== selfId);
      // A learner enrolled in a path course of this group tells which path the group has. A group with none
      // (no learner yet, or none enrolled) is looked up in the courses linked to it.
      const hasPathCourse = cards.some(
        (c) =>
          learnerIds.includes(c.id) &&
          c.courses.some((course) => course.pathwayId && (course.cohortIds || []).includes(g.cohortId))
      );
      const extraCourses = hasPathCourse
        ? []
        : (await fetchCohortCourses(g.cohortId)).filter((c: any) => c.params?.pathwayId);
      return { cohortId: g.cohortId, name: g.name, learnerIds, extraCourses };
    })
  );
  return { learners: cards, groups };
};

/** True when the signed-in Reviewer may see this member (in their my-scope); admins see everyone */
export const isInMyReviewerScope = async (userId: string): Promise<boolean> => {
  const scope = await getMyReviewerScope();
  return scope.all || scope.userIds.includes(userId);
};

/** Runs `fn` over `items` with at most `limit` calls in flight (a team of ~50 must not open hundreds of requests at once) */
const mapWithConcurrency = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

/** Team members loaded at the same time (each one makes 1 enrolment call + 1 tracking call per course + 1 profile read) */
const TEAM_MEMBER_CONCURRENCY = 5;

/**
 * Team member cards for the CFL dashboard: each member's LMS course progress and profile photo.
 *
 * Progress (Task 19) is the member's own LMS tracking: the courses they are enrolled in
 * (enrollments/users-courses?userId=) and each course's module tracking
 * (courses/:courseId/hierarchy/tracking/:userId) — the same data the trainer detail page and the
 * trainer's own home show. Overall progress = the average of those courses. When it cannot be loaded
 * (a call failed) or there is nothing to average (no enrolled course), `progress` is null and the
 * screens show "—"; a figure is never made up.
 */
const buildTrainerCards = async (
  userDetails: any[],
  finalToken: string,
  finalTenantId: string,
  finalAcademicYearId: string
): Promise<Trainer[]> => {
  const profileHeaders = {
    authorization: finalToken ? `Bearer ${finalToken}` : undefined,
    tenantid: finalTenantId,
    academicyearid: finalAcademicYearId,
    organisationid: SWADHAAR_ORGANISATION_ID,
  } as any;

  return mapWithConcurrency(userDetails, TEAM_MEMBER_CONCURRENCY, async (user: any): Promise<Trainer> => {
    const [courseProgress, photoUrl] = await Promise.all([
      fetchSwadhaarUserCourseProgress(user.userId).catch((e): SwadhaarUserCourseProgress[] | null => {
        console.warn(`[CFL] Course progress failed for ${user.userId}`, e);
        return null;
      }),
      // The photo URL is stored in the profile's `name` field by the uploadProfilePhoto flow
      axios
        .get(`${USER_SERVICE_URL}/read/${user.userId}?fieldvalue=true`, { headers: profileHeaders })
        .then((resp) => {
          const url = resp?.data?.result?.userData?.name;
          return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
        })
        .catch(() => null),
    ]);

    const courses = (courseProgress || []).map((c) => ({
      id: c.courseId,
      name: c.name,
      ordering: c.ordering,
      pathwayId: c.pathwayId,
      pathwayName: c.pathwayName,
      pathwayStep: c.pathwayStep,
      cohortIds: c.cohortIds,
      status: c.status,
      // undefined = this course's tracking could not be loaded; shown as "—"
      completionPercentage: c.trackingLoaded ? c.progress : undefined,
      completionCount: c.completedModules,
      totalCount: c.totalModules,
    }));

    const progressUnavailable = courseProgress === null || courses.some((c) => c.completionPercentage === undefined);
    const progress =
      !progressUnavailable && courses.length > 0
        ? Math.floor(courses.reduce((sum, c) => sum + (c.completionPercentage || 0), 0) / courses.length)
        : null;

    // Current level: the course in progress, else the next one to start
    const currentCourse = courses.find((c) => c.status === 'in-progress') || courses.find((c) => c.status === 'locked');
    const currentLevel = progressUnavailable
      ? '—'
      : currentCourse?.name || (courses.length > 0 ? 'Completed All' : '-');

    const location = [
      user.customField?.find((f: any) => f.label === 'STATE' || f.fieldId === 'state')?.value,
      user.customField?.find((f: any) => f.label === 'DISTRICT' || f.fieldId === 'district')?.value,
    ]
      .filter(Boolean)
      .join(' - ');

    return {
      id: user.userId,
      name: joinUserName(user.firstName, user.middleName, user.lastName) || user.username,
      avatarUrl: photoUrl || user.avatar || user.profileImage || undefined,
      currentLevel,
      location,
      progress,
      progressUnavailable,
      // Task 24: the member's organisation role by its display name (cohortmember/list returns the role's name)
      designation: orgRoleDisplayName(undefined, user.role) || undefined,
      courses,
    };
  });
};

/** A user's active groups with the given group role (GET cohortmember/my-groups?role=, user from the token) */
const getMyGroupIds = async (role: 'learner' | 'reviewer', headers: Record<string, string>): Promise<string[]> => {
  const response = await axios.get(`${USER_SERVICE_URL}/cohortmember/my-groups`, { params: { role }, headers });
  const groups = response?.data?.result?.groups;
  return Array.isArray(groups) ? groups.map((g: any) => g.cohortId).filter(Boolean) : [];
};

/**
 * Task 19: the person a team member raises an alert to = the Reviewer of the group(s) where the
 * signed-in user is a Learner (group roles on cohort membership, set by the admin). Taken from the
 * server only: my-groups?role=learner, then the active members of those groups with cohortRole=reviewer.
 * Groups come in name order (my-groups), so with several Reviewers the first group's Reviewer is used.
 * null when no Reviewer is set; the screens then show nobody rather than a guessed name.
 */
export const getMyGroupReviewer = async (): Promise<{ id: string; name: string } | null> => {
  if (typeof window === 'undefined') return null;
  const selfId = localStorage.getItem('userId') || '';
  const token = localStorage.getItem('token') || '';
  const tenantId = resolveTenantId(localStorage.getItem('tenantId') || undefined);
  const headers: Record<string, string> = {
    academicyearid: resolveAcademicYearId(localStorage.getItem('academicYearId') || undefined),
    tenantid: tenantId,
    organisationid: SWADHAAR_ORGANISATION_ID,
    accept: 'application/json, text/plain, */*',
    authorization: `Bearer ${token}`,
  };
  try {
    const groupIds = await getMyGroupIds('learner', headers);
    if (groupIds.length === 0) return null;
    const response = await post(
      `${USER_SERVICE_URL}/cohortmember/list`,
      { limit: 0, offset: 0, filters: { cohortId: groupIds, cohortRole: 'reviewer', status: ['active'] } },
      headers
    );
    const data = response?.data?.data || response?.data;
    const members: any[] = data?.result?.userDetails || [];
    const groupOrder = new Map(groupIds.map((id, i) => [id, i]));
    const reviewer = members
      // Only rows the server marks as Reviewer of one of these groups, never the user themself
      .filter((m: any) => m.cohortRoleCode === 'reviewer' && m.userId && m.userId !== selfId && groupOrder.has(m.cohortId))
      .sort((a: any, b: any) => (groupOrder.get(a.cohortId) ?? 0) - (groupOrder.get(b.cohortId) ?? 0))[0];
    if (!reviewer) return null;
    const name = joinUserName(reviewer.firstName, reviewer.middleName, reviewer.lastName) || reviewer.username || '';
    return { id: reviewer.userId, name };
  } catch (error) {
    console.warn('Could not load the reviewer of my groups:', error);
    return null;
  }
};

export const getTrainerProgress = async (trainerId: string, tenantId: string): Promise<CourseProgress[]> => {
  try {
    const API_URL = `${BASE_URL}/tracking/user_certificate/status/search`;
    
    // 1. Fetch courses the trainer is enrolled in
    const enrolledResponse = await post(API_URL, {
      filters: { tenantId, userId: trainerId },
      offset: 0,
    });
    
    const enrolledData = enrolledResponse?.data?.result?.data || [];
    const courseIds = enrolledData.map((c: any) => c.courseId);
    
    if (courseIds.length === 0) return [];

    // 2. Fetch tracking details for these courses
    const trackingUrl = `${BASE_URL}/tracking/content/course/status`;
    let trackingData: any = {};
    try {
      const trackHeaders: Record<string, string> = { tenantid: tenantId };
      if (typeof window !== 'undefined') {
        const token = localStorage.getItem('token');
        const academicYearId = localStorage.getItem('academicYearId');
        if (token) trackHeaders['authorization'] = `Bearer ${token}`;
        trackHeaders['academicyearid'] = academicYearId || '';
      }
      const trackResp = await axios.post(trackingUrl, {
        userId: [trainerId],
        courseId: courseIds
      }, { headers: trackHeaders });
      trackingData = trackResp.data?.result || {};
    } catch (e) {
      console.warn("Tracking data fetch failed", e);
    }

    // Helper to determine status from tracking data
    const getStatus = (contentId: string): 'completed' | 'in-progress' | 'locked' => {
      // Find tracking info for this user and contentId
      const userTrack = trackingData[trainerId] || [];
      const item = userTrack.find((t: any) => t.contentId === contentId || t.courseId === contentId);
      if (item && item.status === 2) return 'completed';
      if (item && item.status === 1) return 'in-progress';
      return 'locked';
    };

    // 3. Fetch hierarchy for each course
    const courseProgressPromises = courseIds.map(async (courseId: string) => {
      try {
        const hierarchyUrl = `${BASE_URL}/action/content/v3/hierarchy/${courseId}`;
        const hierarchyResp = await axios.get(hierarchyUrl, { headers: { tenantId } });
        const courseData = hierarchyResp.data?.result?.content;
        
        if (!courseData) return null;

        const levels = (courseData.children || []).map((level: any) => {
          const modules = (level.children || []).map((mod: any) => {
            const subtopics = (mod.children || []).map((sub: any) => {
              const lessons = (sub.children || []).map((lesson: any) => ({
                id: lesson.identifier,
                name: lesson.name,
                type: lesson.mimeType === 'application/vnd.sunbird.questionset' ? 'quiz' : 'lesson',
                status: getStatus(lesson.identifier)
              }));
              
              const completedLessons = lessons.filter((l: any) => l.status === 'completed').length;
              return {
                id: sub.identifier,
                name: sub.name,
                status: completedLessons === lessons.length && lessons.length > 0 ? 'completed' : (completedLessons > 0 ? 'in-progress' : 'locked'),
                completionCount: completedLessons,
                totalCount: lessons.length,
                lessons
              };
            });
            
            const completedSubs = subtopics.filter((s: any) => s.status === 'completed').length;
            return {
              id: mod.identifier,
              name: mod.name,
              status: completedSubs === subtopics.length && subtopics.length > 0 ? 'completed' : (completedSubs > 0 ? 'in-progress' : 'locked'),
              completionCount: completedSubs,
              totalCount: subtopics.length,
              subtopics
            };
          });
          
          const completedMods = modules.filter((m: any) => m.status === 'completed').length;
          return {
            name: level.name,
            status: completedMods === modules.length && modules.length > 0 ? 'completed' : (completedMods > 0 ? 'in-progress' : 'locked'),
            modules
          };
        });

        return {
          id: courseData.identifier,
          name: courseData.name,
          levels
        };
      } catch (err) {
        console.error(`Error fetching hierarchy for course ${courseId}`, err);
        return null;
      }
    });

    const progressData = (await Promise.all(courseProgressPromises)).filter(Boolean);
    return progressData as CourseProgress[];
  } catch (error) {
    console.error('Error in getTrainerProgress:', error);
    return [];
  }
};

export const sendAlert = async (feedback: AlertFeedback): Promise<boolean> => {
  const apiUrl = `https://notification.tekdinext.com/notification/inApp`;
  try {
    await post(apiUrl, feedback);
    return true;
  } catch (error) {
    console.error('Error sending alert:', error);
    return false;
  }
};

export interface AlertNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  metadata?: any;
  actionData?: {
    actionData?: any;
    metadata?: any;
    [key: string]: any;
  };
}

export const getAlerts = async (userId: string, tenantId: string, token: string): Promise<AlertNotification[]> => {
  if (!userId || !tenantId || !token) return [];
  const apiUrl = `https://notification.tekdinext.com/notification/inApp?userId=${userId}&limit=50`;
  
  const headers: Record<string, string> = {
    'accept': 'application/json, text/plain, */*',
    'accept-language': 'en-GB,en;q=0.9',
    'tenantid': tenantId,
    'authorization': `Bearer ${token}`
  };

  try {
    const response = await axios.get(apiUrl, { headers });
    const data = response.data?.result?.data || [];
    return data as AlertNotification[];
  } catch (error) {
    console.error('Error fetching alerts:', error);
    return [];
  }
};
