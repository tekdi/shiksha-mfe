import { extractCustomFieldValue } from '@learner/utils/API/userService';

// State, district and branch, in that order ("Maharashtra, Nagpur, Kuhi"). In the Swadhaar user profile the
// district is the `city` field and the branch the `block` field (older profiles: STATE / DISTRICT, and the old
// free-text "Other" branch, branch_other).
const LOCATION_FIELDS = [['STATES', 'STATE'], ['CITY', 'DISTRICT'], ['BLOCK', 'BRANCH', 'BRANCH_OTHER']];

/** Location "State, District, Branch" from the user's own custom fields; '' when none is set. */
export const getProfileLocation = (profileData: any): string => {
  const fields: any[] = Array.isArray(profileData?.customFields) ? profileData.customFields : [];
  const keyOf = (f: any) => String(f?.label ?? f?.name ?? '').toUpperCase();
  return LOCATION_FIELDS.map((keys) => {
    // The first of the field's names that has a value (an empty branch falls back to the "Other" branch)
    for (const key of keys) {
      const value = extractCustomFieldValue(fields.find((f: any) => keyOf(f) === key));
      if (value) return value;
    }
    return '';
  })
    .filter(Boolean)
    .join(', ');
};

/** The location shown on a profile: the admin-set cflLocation field, else "State, Block, City" from the custom fields. */
export const getDisplayLocation = (profileData: any): string => {
  const fields: any[] = Array.isArray(profileData?.customFields) ? profileData.customFields : [];
  const cflLocation = fields.find((f: any) => f?.fieldId === 'cflLocation')?.value;
  return cflLocation || getProfileLocation(profileData);
};

/** Label key for a profile's location row: "District Incharge Location", "ARM Location" or "Trainer Location". */
export const getLocationLabelKey = (role?: string | null): string => {
  // Code or display name ("District In-charge"): compared without spaces and hyphens
  const r = String(role || '').trim().toUpperCase().replace(/[\s-]+/g, '');
  if (r === 'ARM') return 'LEARNER_APP.PROFILE.FIELD_LOCATION_ARM';
  if (r === 'CFL' || r === 'DI' || r === 'CFLINCHARGE' || r === 'DISTRICTINCHARGE') return 'LEARNER_APP.PROFILE.FIELD_LOCATION_DI';
  return 'LEARNER_APP.PROFILE.FIELD_LOCATION_TRAINER';
};

/** Location label key for the signed-in user: from the stored organisation role code, else the given designation */
export const currentLocationLabelKey = (designation?: string | null): string =>
  getLocationLabelKey((typeof window !== 'undefined' && localStorage.getItem('roleCode')) || designation);

/** Role of the user in the tenant they log in to (the admin-assigned role), falling back to profile.role */
export const getProfileRole = (profileData: any): string =>
  profileData?.tenantData?.[0]?.roleName || profileData?.role || localStorage.getItem('userRole') || '';

const isUrl = (value: any): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);

/**
 * The profile photo URL. The photo is saved in the profile's `name`, but the profile read does not always return it,
 * so the URL kept in localStorage after the upload is the fallback. A plain display name is not a photo and is skipped.
 */
export const getProfilePhotoUrl = (profileData?: any, uploadedUrl?: string | null): string | null =>
  [
    uploadedUrl,
    profileData?.name,
    profileData?.basicDetails?.image,
    typeof window !== 'undefined' ? localStorage.getItem('profilePicture') : null,
  ].find(isUrl) || null;
