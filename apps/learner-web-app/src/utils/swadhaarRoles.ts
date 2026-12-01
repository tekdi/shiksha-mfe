import axios from 'axios';
import { SWADHAAR_BASE_URL, SWADHAAR_TENANT_ID } from './API/SwadhaarAuthService';

/**
 * Task 24 (Swadhaar): the organisation role (trainer / cfl / arm) is shown by its display name
 * ("District In-charge"), never by its code ("CFL").
 *
 * The display name lives on the role (Roles.displayName, editable by the admin). The sign-in response
 * (/user/v1/auth tenantData) only carries the role's code and title, so the tenant's organisation roles
 * are read once from rbac/roles/list/roles and kept for the session. When that call is not allowed or
 * fails, the names below (the Swadhaar organisation roles, sql/024_swadhaar_roles_seed) are used.
 */
export const ROLE_DISPLAY_NAME_KEY = 'roleDisplayName';
const ORG_ROLE_NAMES_KEY = 'orgRoleDisplayNames';

/** Last resort only: the display names of the Swadhaar organisation roles, by code */
export const ORG_ROLE_FALLBACK_NAMES: Record<string, string> = {
  trainer: 'Trainer',
  cfl: 'District In-charge',
  arm: 'ARM',
};

interface OrgRoleName {
  code: string;
  title: string;
  displayName: string;
}

const readCachedRoles = (): OrgRoleName[] | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ORG_ROLE_NAMES_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * The tenant's organisation roles with their display names (POST rbac/roles/list/roles), cached in
 * localStorage. null when the server could not be asked (no privilege, offline).
 */
export const loadOrgRoleNames = async (
  token?: string | null,
  tenantId?: string | null
): Promise<OrgRoleName[] | null> => {
  const cached = readCachedRoles();
  if (cached) return cached;
  const authToken = token ?? (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
  if (!authToken) return null;
  const tenant = tenantId || (typeof window !== 'undefined' ? localStorage.getItem('tenantId') : null) || SWADHAAR_TENANT_ID;
  try {
    const response = await axios.post(
      `${SWADHAAR_BASE_URL}/user/v1/rbac/roles/list/roles`,
      { limit: '0', page: 1, filters: { tenantId: tenant, roleType: 'organisation' } },
      { headers: { tenantid: tenant, Authorization: `Bearer ${authToken}` } }
    );
    const result = response?.data?.result;
    if (!Array.isArray(result)) return null;
    const roles: OrgRoleName[] = result
      .filter((r: any) => r?.code)
      .map((r: any) => ({
        code: String(r.code).trim().toLowerCase(),
        title: String(r.title || ''),
        displayName: String(r.displayName || r.title || ''),
      }));
    if (roles.length === 0) return null;
    localStorage.setItem(ORG_ROLE_NAMES_KEY, JSON.stringify(roles));
    return roles;
  } catch (error) {
    console.warn('Could not load the organisation role names:', error);
    return null;
  }
};

/**
 * Display name of an organisation role from its code and/or title (either may be missing):
 * the role's displayName from the server when known, else the Swadhaar default for the code,
 * else the title as given.
 */
export const orgRoleDisplayName = (roleCode?: string | null, roleTitle?: string | null): string => {
  const code = String(roleCode || '').trim().toLowerCase();
  const title = String(roleTitle || '').trim();
  const roles = readCachedRoles() || [];
  const match =
    (code && roles.find((r) => r.code === code)) ||
    (title && roles.find((r) => r.title.toLowerCase() === title.toLowerCase() || r.code === title.toLowerCase()));
  if (match && match.displayName) return match.displayName;
  const fallbackCode = code || title.toLowerCase();
  return ORG_ROLE_FALLBACK_NAMES[fallbackCode] || title;
};

/** Display name of the organisation role in a user profile (/user/v1/read tenantData) */
export const profileRoleDisplayName = (profileData: any): string =>
  orgRoleDisplayName(profileData?.tenantData?.[0]?.roleCode, profileData?.tenantData?.[0]?.roleName || profileData?.role);

/** Works out the signed-in user's role display name and stores it (sign-in, or an older session on load) */
export const storeRoleDisplayName = async (
  roleCode?: string | null,
  roleTitle?: string | null,
  token?: string | null,
  tenantId?: string | null,
  serverDisplayName?: string | null
): Promise<string> => {
  // /user/v1/auth returns tenantData[].displayName; use it when present, no extra call needed
  const fromServer = String(serverDisplayName || '').trim();
  if (fromServer) {
    if (typeof window !== 'undefined') localStorage.setItem(ROLE_DISPLAY_NAME_KEY, fromServer);
    return fromServer;
  }
  await loadOrgRoleNames(token, tenantId);
  const name = orgRoleDisplayName(roleCode, roleTitle);
  if (name && typeof window !== 'undefined') localStorage.setItem(ROLE_DISPLAY_NAME_KEY, name);
  return name;
};

/** The signed-in user's role display name without a server call (stored, else from the stored role code) */
export const currentRoleDisplayName = (): string => {
  if (typeof window === 'undefined') return '';
  return (
    localStorage.getItem(ROLE_DISPLAY_NAME_KEY) ||
    orgRoleDisplayName(localStorage.getItem('roleCode'), localStorage.getItem('userRole'))
  );
};

/** The stored display name; for a session signed in before it was stored, works it out from the stored role */
export const ensureRoleDisplayName = async (): Promise<string> => {
  if (typeof window === 'undefined') return '';
  const stored = localStorage.getItem(ROLE_DISPLAY_NAME_KEY);
  if (stored) return stored;
  return storeRoleDisplayName(localStorage.getItem('roleCode'), localStorage.getItem('userRole'));
};
