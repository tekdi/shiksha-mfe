import axios from 'axios';
import { SWADHAAR_BASE_URL, SWADHAAR_TENANT_ID } from './API/SwadhaarAuthService';

/**
 * Swadhaar group roles. A user is Learner or Reviewer per group (cohort membership), whatever their
 * organisation role, and can be Learner in one group and Reviewer in another.
 *
 * Header tabs (client, 30 Nov):
 * - "My Learning" (learner home, /swadhaar-home): Learner in at least one group, or no team to review.
 * - "Dashboard" (team screens, /cfl/home): Reviewer in at least one group, or a cfl / arm organisation role
 *   (they had the team dashboard before group roles existed and keep it).
 * The app opens on My Learning when that tab is shown, else on Dashboard.
 *
 * The group roles come from the server (GET cohortmember/my-groups, user taken from the token);
 * localStorage only remembers the last answer so pages can decide before the call returns.
 */
export const REVIEWER_FLAG_KEY = 'isReviewer';
export const LEARNER_FLAG_KEY = 'isLearner';

/** Organisation roles that already had the team dashboard before group roles existed */
export const DASHBOARD_ROLE_CODES = ['cfl', 'arm'];
/** Organisation roles that have their own learning (the learner home) */
export const LEARNING_ROLE_CODES = ['trainer'];
/**
 * Roles that have no place in the learner app: platform admin roles (they use the admin portal).
 * Every other role may sign in, including the organisation roles the client adds in Role Management, which
 * work like Trainer. Keep in step with the admin codes the middleware leaves out of its organisation alias
 * (shiksha-middleware permissions.service.ts).
 */
export const ADMIN_ROLE_CODES = [
  'admin',
  'regional_admin',
  'alp_program_admin',
  'finance_admin',
  'reporting_admin',
  'elp_program_admin',
  'outreach_admin',
  'tech_admin',
  'super_admin',
];

/** True when a user with this organisation role code may use the learner app (an empty code is left to the server) */
export const canUseLearnerApp = (roleCode: string): boolean =>
  !roleCode || !ADMIN_ROLE_CODES.includes(roleCode.trim().toLowerCase());

export const MY_LEARNING_PATH = '/swadhaar-home';
export const DASHBOARD_PATH = '/cfl/home';

export interface ReviewerGroup {
  cohortId: string;
  cohortName: string;
}

export interface MyGroupRoles {
  learner: ReviewerGroup[];
  reviewer: ReviewerGroup[];
}

const authHeaders = (token: string, tenantId?: string | null) => {
  const tenant = tenantId || SWADHAAR_TENANT_ID;
  return { tenantid: tenant, 'X-Tenant-Id': tenant, Authorization: `Bearer ${token}` };
};

const toGroup = (g: any): ReviewerGroup => ({ cohortId: g.cohortId, cohortName: g.cohortName });

/**
 * The caller's active groups split by group role (one my-groups call, no role filter). A membership
 * without a group role counts as Learner (the server default). null when the server could not be asked.
 */
export const getMyGroupRoles = async (
  token?: string | null,
  tenantId?: string | null
): Promise<MyGroupRoles | null> => {
  const authToken = token ?? (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
  if (!authToken) return null;
  const tenant = tenantId || (typeof window !== 'undefined' ? localStorage.getItem('tenantId') : null);
  try {
    const response = await axios.get(`${SWADHAAR_BASE_URL}/user/v1/cohortmember/my-groups`, {
      headers: authHeaders(authToken, tenant),
    });
    const groups = response?.data?.result?.groups;
    if (!Array.isArray(groups)) return { learner: [], reviewer: [] };
    const roleOf = (g: any) => String(g?.cohortRoleCode || 'learner').trim().toLowerCase();
    return {
      learner: groups.filter((g: any) => roleOf(g) === 'learner').map(toGroup),
      reviewer: groups.filter((g: any) => roleOf(g) === 'reviewer').map(toGroup),
    };
  } catch (error) {
    console.warn('Could not load my groups:', error);
    return null;
  }
};

/** Keeps the server's answer (or forgets it when it is not known) */
export const storeGroupRoleFlags = (roles: MyGroupRoles | null) => {
  if (typeof window === 'undefined') return;
  if (!roles) {
    localStorage.removeItem(REVIEWER_FLAG_KEY);
    localStorage.removeItem(LEARNER_FLAG_KEY);
    return;
  }
  localStorage.setItem(REVIEWER_FLAG_KEY, String(roles.reviewer.length > 0));
  localStorage.setItem(LEARNER_FLAG_KEY, String(roles.learner.length > 0));
};

export const isReviewerSession = (): boolean =>
  typeof window !== 'undefined' && localStorage.getItem(REVIEWER_FLAG_KEY) === 'true';

export const isLearnerSession = (): boolean =>
  typeof window !== 'undefined' && localStorage.getItem(LEARNER_FLAG_KEY) === 'true';

export interface GroupRoleFlags {
  isLearner: boolean;
  isReviewer: boolean;
}

/** The remembered answer (no server call) */
export const storedGroupRoleFlags = (): GroupRoleFlags => ({
  isLearner: isLearnerSession(),
  isReviewer: isReviewerSession(),
});

let pendingRefresh: Promise<GroupRoleFlags> | null = null;

/**
 * Asks the server again and stores the answer; keeps the stored answer when the server can't be asked.
 * Calls made while one is in flight share it (the tab bar and the page guard ask at the same time).
 */
export const refreshGroupRoles = (): Promise<GroupRoleFlags> => {
  if (!pendingRefresh) {
    pendingRefresh = getMyGroupRoles()
      .then((roles) => {
        if (roles) storeGroupRoleFlags(roles);
        return storedGroupRoleFlags();
      })
      .finally(() => {
        setTimeout(() => {
          pendingRefresh = null;
        }, 0);
      });
  }
  return pendingRefresh;
};

/** The stored organisation role: roleCode when present, else the legacy label (sessions from before roleCode) */
const storedRole = () => ({
  roleCode: (localStorage.getItem('roleCode') || '').trim().toLowerCase(),
  legacyRole: (localStorage.getItem('userRole') || '').trim().toUpperCase(),
});

/** True when the organisation role gives the user learning of their own (trainer) */
export const hasOwnLearning = (): boolean => {
  if (typeof window === 'undefined') return true;
  const { roleCode, legacyRole } = storedRole();
  return roleCode ? LEARNING_ROLE_CODES.includes(roleCode) : legacyRole === 'TRAINER';
};

/** True when the organisation role is one of the dashboard roles (cfl / arm) */
export const hasDashboardRole = (): boolean => {
  if (typeof window === 'undefined') return false;
  const { roleCode, legacyRole } = storedRole();
  return roleCode
    ? DASHBOARD_ROLE_CODES.includes(roleCode)
    : ['CFL', 'DI', 'DISTRICT INCHARGE', 'ARM'].includes(legacyRole);
};

/** The "Dashboard" tab: Reviewer in at least one group, or cfl / arm */
export const canOpenTeamDashboard = (isReviewer: boolean = isReviewerSession()): boolean =>
  hasDashboardRole() || isReviewer;

/** The "My Learning" tab: Learner in at least one group, or nobody to review (everyone has a tab) */
export const canOpenMyLearning = (
  isLearner: boolean = isLearnerSession(),
  isReviewer: boolean = isReviewerSession()
): boolean => isLearner || !canOpenTeamDashboard(isReviewer);

/** Where the app opens (after sign-in, on app open, Home in the bottom bar): My Learning when shown, else Dashboard */
export const landingPath = (
  isLearner: boolean = isLearnerSession(),
  isReviewer: boolean = isReviewerSession()
): string => (canOpenMyLearning(isLearner, isReviewer) ? MY_LEARNING_PATH : DASHBOARD_PATH);

/** A Reviewer without a dashboard role (cfl / arm): the team screens show their group team only */
export const isGroupReviewerOnly = (isReviewer: boolean = isReviewerSession()): boolean =>
  isReviewer && !hasDashboardRole();

/**
 * My Learning shows the courses of the groups the user learns in, not those of the groups they review.
 * A course is tied to a group by the LMS course params.cohortId and params.enrolledCohortIds (set when a
 * learning path is assigned to a group). Courses of a group the user reviews (and does not learn in) are left out; courses without a
 * group, or of a group not known here, stay (the enrolment decides). Unchanged when the groups can't be read.
 */
export const filterToMyLearnerGroupCourses = async <T extends { params?: any }>(courses: T[]): Promise<T[]> => {
  if (courses.length === 0) return courses;
  const roles = await getMyGroupRoles();
  if (!roles) return courses;
  storeGroupRoleFlags(roles);
  const learnerIds = new Set(roles.learner.map((g) => g.cohortId));
  const reviewerIds = new Set(roles.reviewer.map((g) => g.cohortId));
  return courses.filter((course) => {
    // The groups a course was assigned to: the group it is linked to and every group enrolled in its path
    const ids: string[] = [course?.params?.cohortId, ...(Array.isArray(course?.params?.enrolledCohortIds) ? course.params.enrolledCohortIds : [])].filter(Boolean);
    // Kept when it has no group, belongs to a group the user learns in, or to no group the user reviews
    return ids.length === 0 || ids.some((id) => learnerIds.has(id)) || !ids.some((id) => reviewerIds.has(id));
  });
};
