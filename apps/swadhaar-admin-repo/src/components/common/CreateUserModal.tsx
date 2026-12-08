import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { joinUserName } from '@/utils/userName';
import { Box, Typography, Grid } from '@mui/material';
import { useTranslation } from 'next-i18next';
import MasterDataService, { LocationOption } from '@/services/MasterDataService';
import { listBranches, listOrganisations } from '@/services/MastersService';
import { getSessionTenantId } from '@/utils/API/serviceHeaders';
import {
  createUserAccount,
  updateUserAccount,
  getUserDetailsInfo,
  getTenantRoles,
  changeUserRole,
  TenantRole,
} from '@/services/UserService';
import { showToastMessage } from '@/components/Toastify';
import { NEUTRAL } from '@/styles/customTheme';
import CommonButton from './CommonButton';
import CommonDialog from './CommonDialog';
import CommonSelect from './CommonSelect';
import CommonTextField from './CommonTextField';
import AsyncSearchSelect, { AsyncOption } from './AsyncSearchSelect';
import {
  buildCreateUserPayload,
  buildUpdateUserPayload,
  SWADHAAR_FIELD_IDS,
  UserInputFields,
} from '@/utils/userPayloadBuilder';

export interface CreateUserModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialData?: any;
  isEdit?: boolean;
}

interface FormState {
  fullName: string;
  username: string;
  password: string;
  employeeId: string;
  /** Code of the organisation picked in the Organization Name dropdown (sent as organisationCode) */
  organisationCode: string;
  /** Name of that organisation, shown in the dropdown and sent with the code */
  organisationName: string;
  email: string;
  phone: string;
  gender: string;
  state: string;
  district: string;
  /** Branch value (block option id) picked in the Branch dropdown */
  branch: string;
  /** Name of that branch, shown in the dropdown */
  branchName: string;
  program: string;
  role: string;
}

type FieldKey = keyof FormState;
type OrganisationKey = 'employeeId' | 'organisationCode' | 'organisationName';
const ORGANISATION_KEYS: OrganisationKey[] = ['employeeId', 'organisationCode', 'organisationName'];

/**
 * Whether a stored organisation / branch can still be picked. 'inactive' and 'missing' values are shown
 * read-only until the admin picks an active one; 'unknown' = not checked yet.
 */
type MasterStatus = 'unknown' | 'active' | 'inactive' | 'missing';

/** Sentinel gender value meaning "not selected" (kept as-is for the submit logic). */
const GENDER_NOT_SELECTED = 'Select';
const STATE_FIELD_ID = SWADHAAR_FIELD_IDS.STATE;
const PHONE_REGEX = /^\d{10}$/;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
/** Employee ID: letters and digits only, up to 10 characters */
const ALPHANUMERIC_REGEX = /^[A-Za-z0-9]+$/;
const EMPLOYEE_ID_MAX = 10;
/** Drops every character that is not a letter or digit, then cuts to the limit (so other keys type nothing) */
const toAlphanumeric = (value: string, max: number) => value.replace(/[^A-Za-z0-9]/g, '').slice(0, max);
/** Options listed per search in the Organization Name and Branch dropdowns */
const DROPDOWN_PAGE_SIZE = 50;
/** Enough to find a stored branch among every branch of its district */
const DISTRICT_BRANCHES_MAX = 500;
/** Value of the read-only option that shows a stored "Other" branch */
const LEGACY_BRANCH_OTHER = '__legacy_branch_other__';

const GENDER_OPTIONS: { value: string; labelKey: string }[] = [
  { value: GENDER_NOT_SELECTED, labelKey: 'COMMON.SELECT' },
  { value: 'Male', labelKey: 'USERS.FORM.GENDER_MALE' },
  { value: 'Female', labelKey: 'USERS.FORM.GENDER_FEMALE' },
  { value: 'Other', labelKey: 'COMMON.OTHER' },
];

const initialFormState: FormState = {
  fullName: '',
  username: '',
  password: '',
  employeeId: '',
  organisationCode: '',
  organisationName: '',
  email: '',
  phone: '',
  gender: GENDER_NOT_SELECTED,
  state: '',
  district: '',
  branch: '',
  branchName: '',
  program: '',
  role: '',
};

const toStr = (val: any): string => (val !== null && val !== undefined ? String(val) : '');
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const formatGender = (gender?: any) => {
  if (!gender) return GENDER_NOT_SELECTED;
  const g = toStr(gender).trim().toLowerCase();
  if (g === 'male') return 'Male';
  if (g === 'female') return 'Female';
  if (g === 'other') return 'Other';
  return GENDER_NOT_SELECTED;
};

const cleanPlaceholder = (value: any, placeholder: string): string =>
  value && value !== placeholder ? toStr(value) : '';

const phoneFromUsername = (username: string, fallback: string): string =>
  PHONE_REGEX.test(username) ? username : fallback;

const findCustomFieldValue = (customFields: any[], matches: (cf: any) => boolean): string => {
  const field = customFields.find((cf) => matches(cf) && readFieldValue(cf));
  return field ? readFieldValue(field) : '';
};

/** `value` may be an array or a string; `selectedValues` carries {id, value} */
const readFieldValue = (cf: any): string => {
  const raw = Array.isArray(cf?.value) ? cf.value[0] : cf?.value;
  if (raw !== undefined && raw !== null && toStr(raw).trim()) return toStr(raw).trim();
  const selected = cf?.selectedValues?.[0];
  return toStr(selected?.id ?? selected?.value).trim();
};

const hasLabelOrName = (cf: any, names: string[]): boolean =>
  names.includes(cf.label?.toLowerCase()) || names.includes(cf.name?.toLowerCase());

/** Builds the form state from a row of the users list (initial prefill). */
const formStateFromInitialData = (initialData: any): FormState => {
  const rawUsername = toStr(initialData.username);
  // A stored "Other" branch is not a branch option; it is shown read-only (see legacyBranchOther)
  const hasBranchOther = Boolean(toStr(initialData.branchOther).trim());
  return {
    fullName: toStr(initialData.fullName || initialData.name),
    username: rawUsername,
    password: '',
    employeeId: toStr(initialData.employeeId),
    organisationCode: toStr(initialData.organisationCode).trim().toUpperCase(),
    organisationName: toStr(initialData.organisationName),
    email: cleanPlaceholder(toStr(initialData.email), '-'),
    phone: toStr(initialData.phone || initialData.mobile) || phoneFromUsername(rawUsername, ''),
    gender: formatGender(initialData.gender),
    state: toStr(initialData.state),
    district: toStr(initialData.district),
    branch: hasBranchOther ? '' : cleanPlaceholder(initialData.branch, '[Branch]').replace(/^-$/, ''),
    branchName: '',
    program: cleanPlaceholder(initialData.program, '[Program]'),
    role: cleanPlaceholder(initialData.role, '-'),
  };
};

/** The full server profile: form values plus the stored "Other" branch text. */
const readServerUser = (prev: FormState, user: any): { form: FormState; branchOther: string } => {
  const nameFromParts = joinUserName(user.firstName, user.middleName, user.lastName);
  const computedName = nameFromParts || toStr(user.name) || prev.fullName;
  const uEmail = toStr(user.email);
  const uUsername = toStr(user.username);
  const computedPhone = toStr(user.mobile || user.phone) || phoneFromUsername(uUsername, prev.phone);
  const computedGender = formatGender(user.gender);
  const computedRole = toStr(user.role || user.tenantData?.[0]?.roleName) || prev.role;
  const customFields: any[] = user.customFields || user.customField || [];

  const stateVal = findCustomFieldValue(
    customFields,
    (cf) => cf.fieldId === STATE_FIELD_ID || hasLabelOrName(cf, ['state'])
  );
  const districtVal = findCustomFieldValue(
    customFields,
    (cf) => cf.fieldId === SWADHAAR_FIELD_IDS.DISTRICT || hasLabelOrName(cf, ['district'])
  );
  const branchVal = findCustomFieldValue(
    customFields,
    (cf) => cf.fieldId === SWADHAAR_FIELD_IDS.BRANCH || hasLabelOrName(cf, ['branch', 'block'])
  );
  // A stored "Other" branch wins over a dropdown branch left from before
  const branchOtherVal = findCustomFieldValue(
    customFields,
    (cf) => cf.fieldId === SWADHAAR_FIELD_IDS.BRANCH_OTHER || hasLabelOrName(cf, ['branch_other'])
  );

  const organisationCode = toStr(user.organisationCode).trim().toUpperCase();
  const form: FormState = {
    fullName: computedName || prev.fullName,
    username: uUsername || prev.username,
    password: prev.password,
    employeeId: toStr(user.employeeId) || prev.employeeId,
    organisationCode: organisationCode || prev.organisationCode,
    organisationName: toStr(user.organisationName) || prev.organisationName,
    email: uEmail && uEmail !== '-' ? uEmail : prev.email,
    phone: computedPhone || prev.phone,
    gender: computedGender === GENDER_NOT_SELECTED ? prev.gender : computedGender,
    state: stateVal || prev.state,
    district: districtVal || prev.district,
    branch: branchOtherVal ? '' : branchVal || prev.branch,
    branchName: branchOtherVal ? '' : prev.branchName,
    program: toStr(user.program) || prev.program,
    role: computedRole && computedRole !== '-' ? computedRole : prev.role,
  };
  return { form, branchOther: branchOtherVal };
};

const SECTION_TITLE_SX = {
  fontSize: '11px',
  fontWeight: 700,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  color: NEUTRAL.muted,
  mb: 1.4,
} as const;

const FULL_NAME_REGEX = /^[A-Za-z][A-Za-z .'-]*$/;

export const validateFullName = (fullName: string, isEdit: boolean) => {
  if (!fullName) return 'USERS.FORM.ERROR_FULL_NAME_REQUIRED';
  if (fullName.length < 2) return 'USERS.FORM.ERROR_FULL_NAME_MIN';
  return FULL_NAME_REGEX.test(fullName) ? undefined : 'USERS.FORM.ERROR_FULL_NAME_INVALID';
};

/** On create the username is the 10-digit mobile number */
const validateUsername = (username: string, isEdit: boolean) => {
  if (isEdit) return undefined;
  if (!username) return 'USERS.FORM.ERROR_USERNAME_REQUIRED';
  return PHONE_REGEX.test(username) ? undefined : 'USERS.FORM.ERROR_USERNAME_INVALID';
};

/** Email is optional; a typed one must be valid */
const validateEmail = (email: string) => {
  if (!email || email === '-') return undefined;
  return EMAIL_REGEX.test(email) ? undefined : 'USERS.FORM.ERROR_EMAIL_INVALID';
};

const validatePhone = (phone: string) => {
  if (!phone || phone === '-') return 'USERS.FORM.ERROR_PHONE_REQUIRED';
  return PHONE_REGEX.test(phone) ? undefined : 'USERS.FORM.ERROR_PHONE_INVALID';
};

/** Employee ID is mandatory. A stored value the admin did not change is not checked for format (older records). */
const validateEmployeeId = (value: string, unchangedStored: boolean) => {
  const v = value.trim();
  if (!v) return 'USERS.FORM.ERROR_EMPLOYEE_ID_REQUIRED';
  if (unchangedStored) return undefined;
  if (v.length > EMPLOYEE_ID_MAX) return 'USERS.FORM.ERROR_ORG_FIELD_TOO_LONG';
  return ALPHANUMERIC_REGEX.test(v) ? undefined : 'USERS.FORM.ERROR_ORG_FIELD_INVALID';
};

/** i18n keys of the messages under each field; anything else in `errors` is a server message shown as is */
const ERROR_KEY_PREFIX = 'USERS.FORM.';

/** Words in a server message that name a field of this form (checked in this order) */
const SERVER_FIELD_PATTERNS: Array<[FieldKey, RegExp]> = [
  ['employeeId', /employee\s*id|employeeid/i],
  ['organisationCode', /organi[sz]ation\s*(code|name)|organi[sz]ationcode|organi[sz]ationname|\borgani[sz]ation\b(?!\s*role)/i],
  ['role', /organi[sz]ation\s*role|\brole(id)?\b/i],
  ['branch', /\bbranch\b|\bblock\b/i],
  ['district', /\bdistrict\b|\bcity\b/i],
  ['state', /\bstates?\b/i],
  ['phone', /\bphone\b|\bmobile\b/i],
  ['fullName', /full\s*name|fullname|first\s*name|firstname|\bname\b/i],
  ['email', /\bemail\b/i],
];

/** API field names (a `field` property in the error body) to the form field */
const API_FIELD_NAMES: Record<string, FieldKey> = {
  fullname: 'fullName',
  name: 'fullName',
  firstname: 'fullName',
  lastname: 'fullName',
  mobile: 'phone',
  phone: 'phone',
  state: 'state',
  states: 'state',
  district: 'district',
  city: 'district',
  branch: 'branch',
  block: 'branch',
  employeeid: 'employeeId',
  organisationcode: 'organisationCode',
  organizationcode: 'organisationCode',
  organisationname: 'organisationCode',
  organizationname: 'organisationCode',
  organisation: 'organisationCode',
  organization: 'organisationCode',
  role: 'role',
  roleid: 'role',
  organisationrole: 'role',
  organizationrole: 'role',
  email: 'email',
};

/** Every message an error body carries (Nest validation sends `message` as an array) */
const errorMessages = (body: any): string[] => {
  const raw = [body?.params?.errmsg, body?.message, body?.error, body?.result?.message];
  return raw
    .flatMap((m) => (Array.isArray(m) ? m : [m]))
    .filter((m) => typeof m === 'string' && m.trim())
    .map((m: string) => m.trim());
};

/**
 * Field errors in a user-service 400/409 response: { field: message }. A body may name its field
 * (`field` / `params.field`), or say it in the message ("<field> is required", "Organisation code X is inactive").
 * A duplicate Employee ID is matched on its error code, because a duplicate username or email is also a 409.
 */
const serverFieldErrors = (body: any): Partial<Record<FieldKey, string>> => {
  const result: Partial<Record<FieldKey, string>> = {};
  if (!body) return result;
  const messages = errorMessages(body);
  if (toStr(body?.params?.err) === 'EMPLOYEE_ID_EXISTS') {
    result.employeeId = 'USERS.FORM.ERROR_EMPLOYEE_ID_EXISTS';
    return result;
  }
  const namedField = toStr(body?.field || body?.params?.field || body?.result?.field)
    .replace(/[\s_-]/g, '')
    .toLowerCase();
  if (namedField && API_FIELD_NAMES[namedField]) {
    result[API_FIELD_NAMES[namedField]] = messages[0] || 'USERS.FORM.ERROR_FIELD_INVALID';
    return result;
  }
  messages.forEach((message) => {
    const match = SERVER_FIELD_PATTERNS.find(([, pattern]) => pattern.test(message));
    if (match && !result[match[0]]) result[match[0]] = message;
  });
  return result;
};

const isSuccessfulUpdate = (response: any) =>
  response?.responseCode === 'OK' ||
  response?.responseCode === 200 ||
  Boolean(response?.result) ||
  response?.params?.status === 'successful';

const toOrgOption = (org: { code: string; name: string }): AsyncOption => ({
  value: org.code,
  label: org.name || org.code,
  secondary: org.code,
});

const CreateUserModal: React.FC<CreateUserModalProps> = ({
  open,
  onClose,
  onSuccess,
  initialData,
  isEdit = false,
}) => {
  const { t } = useTranslation();
  const [formData, setFormData] = useState<FormState>(initialFormState);
  // Email the user had when the dialog opened; an unchanged email is not sent on edit
  const originalEmailRef = useRef('');
  // Role (name or id) the user had when the dialog opened, to tell whether the admin changed it
  const originalRoleRef = useRef('');
  // Employee ID / Organization values the user had when the dialog opened; unchanged ones are not sent on edit
  const originalOrgRef = useRef<Record<OrganisationKey, string>>({ employeeId: '', organisationCode: '', organisationName: '' });
  // District and branch stored when the dialog opened; an unchanged branch is not sent on edit
  const originalDistrictRef = useRef('');
  const originalBranchRef = useRef('');
  // "Other" branch stored when the dialog opened (Task 29, now retired): shown read-only, cleared once replaced
  const [legacyBranchOther, setLegacyBranchOther] = useState('');
  // Whether the stored organisation / branch is still active (edit only)
  const [orgStatus, setOrgStatus] = useState<MasterStatus>('unknown');
  const [branchStatus, setBranchStatus] = useState<MasterStatus>('unknown');
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [loading, setLoading] = useState<boolean>(false);

  // Dynamic location options
  const [states, setStates] = useState<LocationOption[]>([]);
  const [districts, setDistricts] = useState<LocationOption[]>([]);
  const [tenantRoles, setTenantRoles] = useState<TenantRole[]>([]);

  // Roles for the dropdown (Task 8b): the API's roles a user can hold (Admin + organisation roles, never a
  // group role); the display name is shown, the role id is the value sent on create
  useEffect(() => {
    if (open) {
      getTenantRoles()
        .then(setTenantRoles)
        .catch(() => setTenantRoles([]));
    }
  }, [open]);

  // Edit mode starts with the role name from the user record; swap it for the matching role id
  useEffect(() => {
    if (!formData.role || tenantRoles.length === 0) return;
    if (tenantRoles.some((r) => r.id === formData.role)) return;
    const current = formData.role.toLowerCase();
    const match = tenantRoles.find(
      (r) => r.name.toLowerCase() === current || r.code.toLowerCase() === current || r.label.toLowerCase() === current
    );
    if (match) setFormData((prev) => ({ ...prev, role: match.id }));
  }, [tenantRoles, formData.role]);

  // Fetch states on mount / modal open
  useEffect(() => {
    if (open) {
      MasterDataService.getStates()
        .then((res) => {
          setStates(res);
        })
        .catch((err) => {
          console.error('Failed to fetch states:', err);
        });
    }
  }, [open]);

  // Fetch districts when state changes
  useEffect(() => {
    if (formData.state) {
      MasterDataService.getDistricts(formData.state)
        .then((res) => {
          setDistricts(res);
        })
        .catch((err) => {
          console.error('Failed to fetch districts:', err);
        });
    } else {
      setDistricts([]);
    }
  }, [formData.state]);

  // Reset or initialize on open
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setOrgStatus('unknown');
    setBranchStatus('unknown');
    if (!(initialData && isEdit)) {
      originalOrgRef.current = { employeeId: '', organisationCode: '', organisationName: '' };
      originalDistrictRef.current = '';
      originalBranchRef.current = '';
      setLegacyBranchOther('');
      setFormData(initialFormState);
      return;
    }
    const initialForm = formStateFromInitialData(initialData);
    originalEmailRef.current = initialForm.email;
    originalRoleRef.current = initialForm.role;
    originalOrgRef.current = {
      employeeId: initialForm.employeeId,
      organisationCode: initialForm.organisationCode,
      organisationName: initialForm.organisationName,
    };
    originalDistrictRef.current = initialForm.district;
    originalBranchRef.current = initialForm.branch;
    setLegacyBranchOther(toStr(initialData.branchOther).trim());
    setFormData(initialForm);

    // Call getUserDetailsInfo to fetch complete profile data from server
    const targetUserId = toStr(initialData.userId || initialData.id);
    if (!targetUserId) return;
    getUserDetailsInfo(targetUserId)
      .then((res: any) => {
        const user = res?.result?.userData || res?.userData || res?.result || res;
        if (!user) return;
        setFormData((prev) => {
          const { form: merged, branchOther } = readServerUser(prev, user);
          // Only count the server's values as the originals while the admin has not edited them
          if (prev.email === originalEmailRef.current) originalEmailRef.current = merged.email;
          if (prev.role === originalRoleRef.current) originalRoleRef.current = merged.role;
          ORGANISATION_KEYS.forEach((key) => {
            if (prev[key] === originalOrgRef.current[key]) originalOrgRef.current[key] = merged[key];
          });
          if (prev.district === originalDistrictRef.current) originalDistrictRef.current = merged.district;
          if (prev.branch === originalBranchRef.current) {
            originalBranchRef.current = merged.branch;
            setLegacyBranchOther(branchOther);
          }
          return merged;
        });
      })
      .catch((err) => {
        console.warn('Could not fetch user details for prefill:', err);
      });
  }, [open, initialData, isEdit]);

  // Edit: is the stored organisation still active? An inactive or unknown one stays as it is (read-only)
  // until the admin picks an active organisation
  useEffect(() => {
    if (!open || !isEdit) return;
    const code = formData.organisationCode.trim().toUpperCase();
    if (!code || code !== originalOrgRef.current.organisationCode.trim().toUpperCase()) {
      setOrgStatus(code ? 'active' : 'unknown');
      return;
    }
    let cancelled = false;
    listOrganisations({ page: 0, rowsPerPage: DROPDOWN_PAGE_SIZE, search: code, status: 'all' })
      .then(({ items }) => {
        if (cancelled) return;
        const match = items.find((o) => o.code.toUpperCase() === code);
        setOrgStatus(match ? (match.isActive ? 'active' : 'inactive') : 'missing');
        if (match?.name) {
          setFormData((prev) => (prev.organisationCode === formData.organisationCode ? { ...prev, organisationName: match.name } : prev));
        }
      })
      .catch((err) => {
        console.warn('Could not check the organisation:', err);
        // The server still checks the code; an unchanged one is not sent
        if (!cancelled) setOrgStatus('unknown');
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, formData.organisationCode]);

  // Edit: name and status of the stored branch (users store the branch value; older records may hold its name)
  useEffect(() => {
    if (!open || !isEdit) return;
    const { branch, district } = formData;
    if (!branch || !district || branch !== originalBranchRef.current) {
      setBranchStatus(branch ? 'active' : 'unknown');
      return;
    }
    let cancelled = false;
    listBranches({ page: 0, rowsPerPage: DISTRICT_BRANCHES_MAX, status: 'all', districtValue: district })
      .then(({ items }) => {
        if (cancelled) return;
        const match = items.find((b) => b.value === branch) || items.find((b) => sameText(b.name, branch));
        if (!match) {
          setBranchStatus('missing');
          return;
        }
        // A branch stored by name is the same branch as its value
        originalBranchRef.current = match.value;
        setFormData((prev) => (prev.branch === branch ? { ...prev, branch: match.value, branchName: match.name } : prev));
        setBranchStatus(match.isActive ? 'active' : 'inactive');
      })
      .catch((err) => {
        console.warn('Could not check the branch:', err);
        if (!cancelled) setBranchStatus('unknown');
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, formData.branch, formData.district]);

  // Match state label or value with states list once loaded
  useEffect(() => {
    if (states.length > 0 && formData.state) {
      const match = states.find(
        (s) =>
          s.value === formData.state ||
          s.label.toLowerCase() === formData.state.toLowerCase()
      );
      if (match && match.value !== formData.state) {
        setFormData((prev) => ({ ...prev, state: match.value }));
      }
    }
  }, [states, formData.state]);

  // Match district label or value with districts list once loaded
  useEffect(() => {
    if (districts.length > 0 && formData.district) {
      const match = districts.find(
        (d) =>
          d.value === formData.district ||
          d.label.toLowerCase() === formData.district.toLowerCase()
      );
      if (match && match.value !== formData.district) {
        if (formData.district === originalDistrictRef.current) originalDistrictRef.current = match.value;
        setFormData((prev) => ({ ...prev, district: match.value }));
      }
    }
  }, [districts, formData.district]);

  const roleOptions = React.useMemo(() => {
      // A role deactivated in Role Management is not offered for a user, except the one this user holds now
    const options = tenantRoles
      .filter((r) => r.isActive || r.id === formData.role || r.name.toLowerCase() === (formData.role || '').toLowerCase())
      .map((r) => ({ value: r.id, label: r.label }));
    const currentName = (formData.role && formData.role !== '-' ? formData.role : '').trim();
    // Edit mode, before the role ids have loaded: keep the user's current role name visible
    if (currentName && !options.some((o) => o.value === currentName)) {
      options.push({ value: currentName, label: currentName });
    }
    return options;
  }, [tenantRoles, formData.role]);

  // Organization Name dropdown: active organisations only, searched on the server by name or code
  const fetchOrganisationOptions = useCallback(
    (search: string) =>
      listOrganisations({ page: 0, rowsPerPage: DROPDOWN_PAGE_SIZE, search, status: 'active' }).then(({ items }) =>
        items.map(toOrgOption)
      ),
    []
  );

  // Branch dropdown: active branches of the chosen district
  const fetchBranchOptions = useCallback(
    (search: string) =>
      formData.district
        ? listBranches({
            page: 0,
            rowsPerPage: DROPDOWN_PAGE_SIZE,
            search,
            status: 'active',
            districtValue: formData.district,
          }).then(({ items }) =>
            items.map((b) => ({ value: b.value, label: b.name, secondary: b.code || undefined }))
          )
        : Promise.resolve([]),
    [formData.district]
  );

  const orgIsLegacy = isEdit && (orgStatus === 'inactive' || orgStatus === 'missing') &&
    formData.organisationCode === originalOrgRef.current.organisationCode;
  const branchIsLegacy = isEdit && (branchStatus === 'inactive' || branchStatus === 'missing') &&
    Boolean(formData.branch) && formData.branch === originalBranchRef.current;
  // The stored "Other" branch is shown while no branch is picked in the user's original district
  const showLegacyBranchOther = isEdit && Boolean(legacyBranchOther) && !formData.branch &&
    formData.district === originalDistrictRef.current;

  // Memoised: a new value object on every render would make the dropdown reset what the admin is typing
  const orgValue = useMemo<AsyncOption | null>(
    () =>
      formData.organisationCode
        ? { ...toOrgOption({ code: formData.organisationCode, name: formData.organisationName }), disabled: orgIsLegacy }
        : null,
    [formData.organisationCode, formData.organisationName, orgIsLegacy]
  );

  const branchValue = useMemo<AsyncOption | null>(() => {
    if (formData.branch) {
      return { value: formData.branch, label: formData.branchName || formData.branch, disabled: branchIsLegacy };
    }
    return showLegacyBranchOther ? { value: LEGACY_BRANCH_OTHER, label: legacyBranchOther, disabled: true } : null;
  }, [formData.branch, formData.branchName, branchIsLegacy, showLegacyBranchOther, legacyBranchOther]);

  const employeeIdUnchanged = isEdit &&
    Boolean(originalOrgRef.current.employeeId.trim()) &&
    formData.employeeId.trim() === originalOrgRef.current.employeeId.trim();

  /** Every client-side error of the form: mandatory fields (Task 26) and formats */
  const clientErrors = (form: FormState): Partial<Record<FieldKey, string>> => {
    const all: Partial<Record<FieldKey, string | undefined>> = {
      fullName: validateFullName(toStr(form.fullName).trim(), isEdit),
      username: validateUsername(toStr(form.username).trim(), isEdit),
      email: validateEmail(toStr(form.email).trim()),
      phone: validatePhone(toStr(form.phone).trim()),
      employeeId: validateEmployeeId(form.employeeId, employeeIdUnchanged),
      organisationCode: form.organisationCode.trim() ? undefined : 'USERS.FORM.ERROR_ORG_REQUIRED',
      state: form.state ? undefined : 'USERS.FORM.ERROR_STATE_REQUIRED',
      role: form.role ? undefined : 'USERS.FORM.ERROR_ROLE_REQUIRED',
      gender: form.gender === GENDER_NOT_SELECTED ? 'USERS.FORM.ERROR_GENDER_REQUIRED' : undefined,
      password: !isEdit && form.password && form.password.length < 8 ? 'USERS.FORM.ERROR_PASSWORD_MIN' : undefined,
    };
    const result: Partial<Record<FieldKey, string>> = {};
    (Object.keys(all) as FieldKey[]).forEach((key) => {
      if (all[key]) result[key] = all[key];
    });
    return result;
  };

  const currentClientErrors = clientErrors(formData);
  // Create and edit need every mandatory field filled and valid before the button enables
  const canCreate = Object.keys(currentClientErrors).length === 0;

  /** Sets fields and shows each changed field's current error (server errors are dropped once a field changes) */
  const updateFields = (changes: Partial<FormState>) => {
    const next = { ...formData, ...changes };
    // On create the username and phone number mirror each other (either can be edited) until they differ
    const linked = formData.username === formData.phone;
    if (!isEdit && linked && changes.phone !== undefined) next.username = changes.phone;
    if (!isEdit && linked && changes.username !== undefined) next.phone = changes.username.slice(0, 10);
    // Cascade clear child location fields
    if (changes.state !== undefined && changes.state !== formData.state) {
      next.district = '';
      next.branch = '';
      next.branchName = '';
    } else if (changes.district !== undefined && changes.district !== formData.district) {
      next.branch = '';
      next.branchName = '';
    }
    setFormData(next);

    const live = clientErrors(next);
    setErrors((prev) => {
      const updated = { ...prev };
      (Object.keys(changes) as FieldKey[]).forEach((key) => {
        updated[key] = live[key];
      });
      if (changes.state !== undefined || changes.district !== undefined) updated.branch = undefined;
      return updated;
    });
  };

  const handleChange = (field: FieldKey, value: string) => updateFields({ [field]: toStr(value) } as Partial<FormState>);

  const validate = (): boolean => {
    setErrors(currentClientErrors);
    return canCreate;
  };

  /**
   * Employee ID / Organization fields for the request. Create sends what is filled in. Edit sends only
   * changed fields (undefined keeps the stored value), and the name with a changed code.
   */
  const organisationInput = (): Pick<UserInputFields, OrganisationKey> => {
    if (!isEdit) {
      return {
        employeeId: formData.employeeId,
        organisationCode: formData.organisationCode,
        organisationName: formData.organisationName,
      };
    }
    const changed = (key: OrganisationKey) => !sameText(formData[key], originalOrgRef.current[key]);
    const codeChanged = changed('organisationCode');
    return {
      employeeId: changed('employeeId') ? formData.employeeId : undefined,
      organisationCode: codeChanged ? formData.organisationCode : undefined,
      organisationName: codeChanged ? formData.organisationName : undefined,
    };
  };

  /**
   * Branch for the request. Edit sends the branch only when it changed, so a stored inactive branch can stay
   * while other fields are saved, and sends branchOther '' to clear a stored "Other" branch once it is replaced.
   */
  const branchInput = (): Pick<UserInputFields, 'branch' | 'branchOther'> => {
    if (!isEdit) return { branch: formData.branch };
    const branchChanged = Boolean(formData.branch) && formData.branch !== originalBranchRef.current;
    const otherReplaced = Boolean(legacyBranchOther) &&
      (Boolean(formData.branch) || formData.district !== originalDistrictRef.current);
    return {
      branch: branchChanged ? formData.branch : undefined,
      branchOther: otherReplaced ? '' : undefined,
    };
  };

  /** Shows the field errors of a 400/409 response under their fields; false when it names no field */
  const showServerFieldErrors = (body: any): boolean => {
    const fieldErrors = serverFieldErrors(body);
    const fields = Object.keys(fieldErrors) as FieldKey[];
    if (fields.length === 0) return false;
    setErrors((prev) => ({ ...prev, ...fieldErrors }));
    showToastMessage(errorLabel(fieldErrors[fields[0]] as string), 'error');
    return true;
  };

  const submitEdit = async (inputFields: UserInputFields) => {
    const targetUserId = toStr(initialData?.userId || initialData?.id);
    if (!targetUserId) {
      showToastMessage(t('USERS.FORM.USER_ID_MISSING'), 'error');
      return;
    }

    const emailChanged = formData.email.trim() !== originalEmailRef.current.trim();
    const updatePayload = buildUpdateUserPayload({
      ...inputFields,
      email: emailChanged ? inputFields.email : undefined,
    });
    const response = await updateUserAccount(targetUserId, updatePayload);

    // A changed role is a separate call: the old role is removed, then the new one assigned
    const originalRole = originalRoleRef.current.trim().toLowerCase();
    const oldRole = tenantRoles.find((r) => r.id === originalRoleRef.current || r.name.toLowerCase() === originalRole);
    const roleChanged = Boolean(formData.role) && formData.role !== '-' && (oldRole ? oldRole.id !== formData.role : false);
    if (isSuccessfulUpdate(response) && roleChanged && oldRole) {
      await changeUserRole(targetUserId, oldRole.id, formData.role);
    }

    if (isSuccessfulUpdate(response)) {
      showToastMessage(response?.params?.successmessage || t('USERS.FORM.UPDATE_SUCCESS'), 'success');
      onSuccess?.();
      onClose();
    } else if (!showServerFieldErrors(response)) {
      showToastMessage(
        response?.params?.errmsg || response?.message || t('USERS.FORM.UPDATE_FAILED'),
        'error'
      );
    }
  };

  const handleSubmit = async () => {
    if (!validate()) {
      return;
    }

    setLoading(true);
    try {
      const inputFields: UserInputFields = {
        fullName: formData.fullName,
        email: formData.email,
        phone: formData.phone,
        ...organisationInput(),
        username: formData.username,
        password: formData.password,
        gender: formData.gender === GENDER_NOT_SELECTED ? undefined : formData.gender,
        role: formData.role || undefined,
        roleName: tenantRoles.find((r) => r.id === formData.role)?.name,
        state: formData.state,
        district: formData.district,
        ...branchInput(),
        program: formData.program,
      };

      if (isEdit) {
        await submitEdit(inputFields);
        return;
      }

      // Create flow
      const payload = buildCreateUserPayload(inputFields, getSessionTenantId());
      const response = await createUserAccount(payload);

      if (
        response?.responseCode === 'OK' ||
        response?.result ||
        response?.params?.status === 'successful'
      ) {
        showToastMessage(t('USERS.FORM.CREATE_SUCCESS'), 'success');
        onSuccess?.();
        onClose();
        setFormData(initialFormState);
      } else if (!showServerFieldErrors(response)) {
        const errorMsg =
          response?.params?.errmsg ||
          response?.message ||
          t('USERS.FORM.CREATE_FAILED');
        showToastMessage(errorMsg, 'error');
      }
    } catch (err: any) {
      console.error(isEdit ? 'Update user error:' : 'Create user error:', err);
      if (showServerFieldErrors(err?.response?.data)) return;
      const errMsg =
        err?.response?.data?.params?.errmsg ||
        err?.response?.data?.message ||
        err?.message ||
        t(isEdit ? 'USERS.FORM.UPDATE_ERROR' : 'USERS.FORM.CREATE_ERROR');
      showToastMessage(errMsg, 'error');
    } finally {
      setLoading(false);
    }
  };

  /** Errors hold i18n keys, or a server message shown as it came */
  const errorLabel = (message: string) => (message.startsWith(ERROR_KEY_PREFIX) ? t(message) : message);
  const errorText = (field: FieldKey) => (errors[field] ? errorLabel(errors[field] as string) : undefined);

  const districtPlaceholder = formData.state
    ? t('USERS.FORM.SELECT_DISTRICT')
    : t('USERS.FORM.SELECT_STATE_FIRST');
  const branchPlaceholder = formData.district
    ? t('USERS.FORM.BRANCH_SEARCH_PLACEHOLDER')
    : t('USERS.FORM.SELECT_DISTRICT_FIRST');

  return (
    <CommonDialog
      open={open}
      onClose={onClose}
      disableBackdropClose
      showCloseIcon
      dividers
      loading={loading}
      maxWidth="md"
      paperMaxWidth="740px"
      title={isEdit ? t('USERS.FORM.EDIT_TITLE') : t('USERS.FORM.CREATE_TITLE')}
      subtitle={t('COMMON.FIELDS_MANDATORY')}
      actions={
        <>
          <CommonButton variant="outlined" onClick={onClose} disabled={loading}>
            {t('COMMON.CANCEL')}
          </CommonButton>
          <CommonButton variant="dark" onClick={handleSubmit} loading={loading} disabled={!canCreate}>
            {isEdit ? t('COMMON.SAVE_CHANGES') : t('USERS.FORM.CREATE_USER')}
          </CommonButton>
        </>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.2 }}>
        {/* 1. PERSONAL DETAILS */}
        <Box>
          <Typography sx={SECTION_TITLE_SX}>{t('USERS.FORM.SECTION_PERSONAL')}</Typography>

          <Grid container spacing={2}>
            {/* Full name */}
            <Grid item xs={12} sm={6}>
              <CommonTextField
                label={t('USERS.FORM.FULL_NAME')}
                required
                value={formData.fullName}
                onChange={(e) => handleChange('fullName', e.target.value)}
                error={Boolean(errors.fullName)}
                helperText={errorText('fullName')}
              />
            </Grid>

            {/* Username (optional on create, falls back to the phone number; read-only when editing) */}
            <Grid item xs={12} sm={6}>
              <CommonTextField
                label={t('USERS.FORM.USERNAME')}
                required={!isEdit}
                value={formData.username}
                onChange={(e) => handleChange('username', isEdit ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 10))}
                error={Boolean(errors.username)}
                helperText={errorText('username')}
                hint={isEdit ? undefined : t('USERS.FORM.USERNAME_HINT')}
                disabled={isEdit}
              />
            </Grid>

            {/* Employee ID (unique within its organisation) */}
            <Grid item xs={12} sm={6}>
              <CommonTextField
                label={t('USERS.FORM.EMPLOYEE_ID')}
                required
                value={formData.employeeId}
                onChange={(e) => handleChange('employeeId', toAlphanumeric(e.target.value, EMPLOYEE_ID_MAX))}
                error={Boolean(errors.employeeId)}
                helperText={errorText('employeeId')}
                hint={t('USERS.FORM.EMPLOYEE_ID_HINT')}
              />
            </Grid>

            {/* Organization Name (F8): active organisations; the picked one's code is what is saved */}
            <Grid item xs={12} sm={6}>
              <AsyncSearchSelect
                id="create-user-organisation"
                label={t('USERS.FORM.ORGANISATION_NAME')}
                required
                value={orgValue}
                onChange={(option) =>
                  updateFields({
                    organisationCode: option && !option.disabled ? option.value : '',
                    organisationName: option && !option.disabled ? option.label : '',
                  })
                }
                fetchOptions={fetchOrganisationOptions}
                placeholder={t('USERS.FORM.ORGANISATION_SEARCH_PLACEHOLDER')}
                noOptionsText={t('USERS.FORM.NO_MATCHES')}
                loadingText={t('USERS.FORM.LOADING_OPTIONS')}
                error={Boolean(errors.organisationCode)}
                helperText={errorText('organisationCode')}
                hint={orgIsLegacy ? t('USERS.FORM.ORGANISATION_INACTIVE_HINT') : t('USERS.FORM.ORGANISATION_HINT')}
              />
            </Grid>

            {/* Email address (optional) */}
            <Grid item xs={12} sm={6}>
              <CommonTextField
                label={t('USERS.FORM.EMAIL')}
                type="email"
                value={formData.email}
                onChange={(e) => handleChange('email', e.target.value)}
                error={Boolean(errors.email)}
                helperText={errorText('email')}
                hint={t('USERS.FORM.EMAIL_HINT') || undefined}
              />
            </Grid>

            {/* Phone number */}
            <Grid item xs={12} sm={6}>
              <CommonTextField
                label={t('USERS.FORM.PHONE')}
                required
                type="tel"
                value={formData.phone}
                onChange={(e) => handleChange('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
                error={Boolean(errors.phone)}
                helperText={errorText('phone')}
                hint={t('USERS.FORM.PHONE_HINT')}
              />
            </Grid>

            {/* Gender */}
            <Grid item xs={12} sm={6}>
              <CommonSelect
                label={t('USERS.FORM.GENDER')}
                required
                error={Boolean(errors.gender)}
                helperText={errorText('gender')}
                value={formData.gender}
                onChange={(value) => handleChange('gender', value)}
                options={GENDER_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
              />
            </Grid>
          </Grid>
        </Box>

        {/* 2. LOCATION AND PROGRAM */}
        <Box>
          <Typography sx={SECTION_TITLE_SX}>{t('USERS.FORM.SECTION_LOCATION')}</Typography>

          <Grid container spacing={2}>
            {/* State */}
            <Grid item xs={12} sm={6}>
              <CommonSelect
                label={t('USERS.FORM.STATE')}
                required
                value={formData.state}
                placeholder={t('USERS.FORM.SELECT_STATE')}
                searchable
                searchPlaceholder={t('FILTERS.SEARCH_STATE')}
                error={Boolean(errors.state)}
                helperText={errorText('state')}
                onChange={(value) => handleChange('state', value)}
                options={states.map((s) => ({ value: s.value, label: s.label }))}
              />
            </Grid>

            {/* District */}
            <Grid item xs={12} sm={6}>
              <CommonSelect
                label={t('USERS.FORM.DISTRICT')}
                value={formData.district}
                placeholder={districtPlaceholder}
                searchable
                searchPlaceholder={t('FILTERS.SEARCH_DISTRICT')}
                disabled={!formData.state}
                error={Boolean(errors.district)}
                helperText={errorText('district')}
                onChange={(value) => handleChange('district', value)}
                options={districts.map((d) => ({ value: d.value, label: d.label }))}
              />
            </Grid>

            {/* Branch (F9): active branches of the district */}
            <Grid item xs={12} sm={6}>
              <AsyncSearchSelect
                id="create-user-branch"
                label={t('USERS.FORM.BRANCH')}
                value={branchValue}
                onChange={(option) =>
                  updateFields({
                    branch: option && !option.disabled ? option.value : '',
                    branchName: option && !option.disabled ? option.label : '',
                  })
                }
                fetchOptions={fetchBranchOptions}
                fetchKey={formData.district}
                disabled={!formData.district}
                placeholder={branchPlaceholder}
                noOptionsText={t('USERS.FORM.NO_MATCHES')}
                loadingText={t('USERS.FORM.LOADING_OPTIONS')}
                error={Boolean(errors.branch)}
                helperText={errorText('branch')}
                hint={branchIsLegacy || showLegacyBranchOther ? t('USERS.FORM.BRANCH_LEGACY_HINT') : undefined}
              />
            </Grid>
          </Grid>
        </Box>

        {/* 3. ROLE (the option value is the role id that user/v1/create expects) */}
        <Box>
          <Typography sx={SECTION_TITLE_SX}>{t('USERS.FORM.SECTION_ROLE')}</Typography>

          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <CommonSelect
                label={t('USERS.FORM.ROLE')}
                required
                value={formData.role}
                placeholder={t('USERS.FORM.SELECT_ROLE')}
                error={Boolean(errors.role)}
                helperText={errorText('role')}
                onChange={(value) => handleChange('role', value)}
                options={roleOptions}
              />
              <Typography sx={{ fontSize: '12px', color: NEUTRAL.muted, mt: 0.5, lineHeight: 1.4 }}>
                {t('USERS.FORM.ROLE_HINT')}
              </Typography>
            </Grid>
          </Grid>
        </Box>
      </Box>
    </CommonDialog>
  );
};

export default CreateUserModal;
