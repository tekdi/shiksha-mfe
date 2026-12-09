import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/router';
import { Box, Typography, Chip, IconButton, Menu, MenuItem, Tooltip, Snackbar, Alert } from '@mui/material';
import PersonAddAlt1Icon from '@mui/icons-material/PersonAddAlt1';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../next-i18next.config.js';
import { joinUserName } from '@/utils/userName';
import { readUserLocation } from '@/utils/userLocation';
import SDBVHierarchyFilter, { SDBVFilterValues } from '@/components/common/SDBVHierarchyFilter';
import SwadhaarDataTable, { ColumnDef } from '@/components/common/SwadhaarDataTable';
import CreateUserModal from '@/components/common/CreateUserModal';
import CommonButton from '@/components/common/CommonButton';
import CommonDialog from '@/components/common/CommonDialog';
import PageHeader from '@/components/common/PageHeader';
import { NEUTRAL } from '@/styles/customTheme';
import {
  blockUser,
  deleteUser,
  getTenantRoles,
  listUsersByRoles,
  roleLabelFor,
  RoleOption,
  TenantRole,
  toActiveRoleOptions,
  unblockUser,
} from '@/services/UserService';
import { apiErrorMessage } from '@/utils/concurrency';
import { SWADHAAR_FIELD_IDS } from '@/utils/userPayloadBuilder';

export interface UserRowItem {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  role: string;
  stateDistrict: string;
  branch: string;
  program: string;
  status: string;
  firstName?: string;
  lastName?: string;
  middleName?: string;
  username?: string;
  mobile?: string;
  phone?: string;
  employeeId?: string;
  organisationCode?: string;
  organisationName?: string;
  gender?: string;
  state?: string;
  district?: string;
  rawUser?: any;
}

type UserDialogType = 'block' | 'unblock' | 'delete';

// Shown when a user has no role (no Aspire "Student" fallback for Swadhaar)
const NO_ROLE = '-';
const STATUS_BLOCKED = 'blocked';
// Blocking sets a user inactive, so both statuses count as blocked
const BLOCKED_STATUSES = new Set([STATUS_BLOCKED, 'inactive']);
const isBlockedStatus = (status?: string) => BLOCKED_STATUSES.has(status?.toLowerCase() ?? '');
const STATUS_ACTIVE = 'active';
const PHONE_REGEX = /^\d{10}$/;

const DEFAULT_FILTERS: SDBVFilterValues = {
  search: '',
  status: 'all',
  role: 'all',
  state: 'all',
  district: 'all',
  branch: 'all',
  program: 'all',
  organisationCode: '',
};

const MENU_ITEM_SX = { fontSize: '13px', py: 0.8, color: '#1F2937', fontWeight: 500 };
const CELL_TEXT_SX = { fontSize: '13px', color: '#4B5563', whiteSpace: 'nowrap' };

/** i18n keys for status values that have a translated label. */
const STATUS_LABEL_KEYS: Record<string, string> = {
  active: 'COMMON.ACTIVE',
  inactive: 'COMMON.INACTIVE',
  blocked: 'COMMON.BLOCKED',
  archived: 'COMMON.ARCHIVED',
  draft: 'COMMON.DRAFT',
};

const toStr = (val: any): string => (val !== null && val !== undefined ? String(val).trim() : '');

const lower = (val: any): string | undefined => val?.toLowerCase();

/** Returns the trimmed first value of the matching custom field, or undefined when there is none. */
const findCustomFieldValue = (customFields: any[], matcher: (cf: any) => boolean): string | undefined => {
  const field = customFields.find(matcher);
  if (!field?.value) return undefined;
  const val = Array.isArray(field.value) ? field.value[0] : field.value;
  return val ? toStr(val) : undefined;
};

const isStateField = (cf: any) =>
  cf.fieldId === '1c5e2836-4831-4b34-b963-8aeffd1c14f7' ||
  cf.fieldId === 'c572783a-4a0b-4936-8172-c2009d2453e3' ||
  cf.fieldId === SWADHAAR_FIELD_IDS.STATE ||
  lower(cf.label) === 'state' ||
  lower(cf.name) === 'state';

const isDistrictField = (cf: any) =>
  cf.fieldId === SWADHAAR_FIELD_IDS.DISTRICT ||
  cf.fieldId === 'd0368400-8529-407e-b8c6-f41c29297fa6' ||
  lower(cf.label) === 'city' ||
  lower(cf.label) === 'district' ||
  lower(cf.name) === 'city' ||
  lower(cf.name) === 'district';

const isBranchField = (cf: any) =>
  cf.fieldId === SWADHAAR_FIELD_IDS.BRANCH ||
  cf.fieldId === 'ac8dcb40-8c45-4acb-b4ea-4d6282c51c22' ||
  lower(cf.label)?.includes('university or college') ||
  lower(cf.label) === 'branch' ||
  lower(cf.label) === 'block' ||
  lower(cf.name) === 'branch' ||
  lower(cf.name) === 'block';

const isProgramField = (cf: any) =>
  cf.fieldId === '1b92932d-648b-4b26-9f12-f43cec5416ef' ||
  cf.fieldId === 'a64e51c9-082f-498f-a824-2c8fad206eae' ||
  lower(cf.label)?.includes('field(s) of study') ||
  lower(cf.label) === 'program' ||
  lower(cf.name) === 'program';

/** Maps a raw API user record to a table row. */
const mapUserRow = (u: any, idx: number): UserRowItem => {
  const userId = toStr(u.userId || u.id || `user-${idx}`);
  const fn = toStr(u.firstName);
  const ln = toStr(u.lastName);
  const mn = toStr(u.middleName);
  const uUsername = toStr(u.username);
  const name = joinUserName(fn, mn, ln) || toStr(u.name) || uUsername || '-';
  const email = u.email && u.email !== '-' ? toStr(u.email) : uUsername || '-';
  const actualRole = toStr(u.role || u.tenantData?.[0]?.roleName) || NO_ROLE;

  // Extract phone/mobile as clean string
  const rawMobile = toStr(u.mobile || u.phone);
  const usernameIsPhone = PHONE_REGEX.test(uUsername);
  const mobile = rawMobile || (usernameIsPhone ? uUsername : '');

  // Employee ID and Organization come from their own columns; the username is never an Employee ID
  const employeeId = toStr(u.employeeId);
  const organisationCode = toStr(u.organisationCode);
  const organisationName = toStr(u.organisationName);

  // Extract location fields from customFields, direct properties, and country fields
  let userState = toStr(u.state);
  let userDistrict = toStr(u.district || u.city);
  let userBranch = toStr(u.branch || u.block);
  const branchOther = readUserLocation(u).branchOther;
  let userProgram = toStr(u.program);

  if (Array.isArray(u.customFields)) {
    userState = findCustomFieldValue(u.customFields, isStateField) ?? userState;
    userDistrict = findCustomFieldValue(u.customFields, isDistrictField) ?? userDistrict;
    userBranch = findCustomFieldValue(u.customFields, isBranchField) ?? userBranch;
    userProgram = findCustomFieldValue(u.customFields, isProgramField) ?? userProgram;
  }

  // Build stateDistrict display string
  const locParts = [userState, userDistrict].filter(Boolean);
  const stateDistrict =
    locParts.length > 0
      ? locParts.join(' · ')
      : toStr(u.country || u.permanentCountry || u.currentCountry || '-');

  return {
    id: userId,
    userId,
    fullName: name,
    firstName: u.firstName || '',
    lastName: u.lastName || '',
    middleName: u.middleName || '',
    username: u.username || '',
    email,
    role: actualRole,
    mobile,
    phone: mobile,
    employeeId,
    organisationCode,
    organisationName,
    gender: u.gender || '',
    state: userState,
    district: userDistrict,
    // A branch typed in under "Other" is shown instead of the dropdown branch
    branch: branchOther || (userBranch && userBranch !== '[Branch]' ? userBranch : '-'),
    program: userProgram && userProgram !== '[Program]' ? userProgram : '-',
    stateDistrict,
    status: u.status || 'Active',
    rawUser: u,
  };
};

/** Collects unique non-empty string values from the API list. */
const collectUnique = (list: any[], pick: (u: any) => any): string[] =>
  Array.from(new Set(list.map(pick).filter((v: any) => typeof v === 'string' && v.length > 0)));

// Status chip colors matching exact user specification
const getStatusChipStyles = (status: string) => {
  const s = status.toLowerCase();
  if (s === 'archived' || s === 'inactive') {
    return {
      color: '#9F1239',
      backgroundColor: 'rgba(159, 18, 57, 0.12)', // faint shade of #9F1239
    };
  }
  if (s === 'active') {
    return {
      color: '#15803D',
      backgroundColor: '#DCFCE7',
    };
  }
  if (s === 'draft') {
    return {
      color: '#B45309',
      backgroundColor: '#FEF3C7',
    };
  }
  if (s === 'blocked') {
    return {
      color: '#DC2626',
      backgroundColor: '#FEE2E2',
    };
  }
  return {
    color: '#374151',
    backgroundColor: '#F3F4F6',
  };
};

/** Display label for a status value; unknown statuses are shown capitalised as before. */
const getStatusLabel = (status: string, t: (key: string) => string): string => {
  const key = STATUS_LABEL_KEYS[status.toLowerCase()];
  if (key) return t(key);
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
};

/**
 * Adds the search term to the list filters. The API's searchtext matches part of the name, email,
 * mobile number or Employee ID, so partial typing works (e.g. the first digits of a mobile number).
 */
const applySearchFilters = (filters: Record<string, any>, search: string) => {
  const trimmed = search.trim();
  if (trimmed) filters.searchtext = trimmed;
};

/** Adds the new non-empty values to the list, without duplicates, sorted */
/** The distinct non-empty values, sorted */
const distinctSorted = (values: string[]): string[] =>
  Array.from(new Set(values.filter((v) => v && v !== '-'))).sort((a, b) => a.localeCompare(b));

/** Enough to cover every user of the tenant when the organisation codes in use are collected */
const ORG_CODE_SCAN_LIMIT = 5000;

const hasFilterValue = (v?: string): v is string => Boolean(v) && v !== 'all';

/** Location filters use the field option values: states, city (district) and block */
const applyLocationFilters = (target: Record<string, any>, values: SDBVFilterValues) => {
  const block = values.block || values.branch;
  if (hasFilterValue(values.state)) target.states = values.state;
  if (hasFilterValue(values.district)) target.city = values.district;
  if (hasFilterValue(block)) target.block = block;
};

export default function UsersPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [users, setUsers] = useState<UserRowItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(0);
  const [rowsPerPage, setRowsPerPage] = useState<number>(10);

  // Common Hierarchy & Search Filter State
  const [filters, setFilters] = useState<SDBVFilterValues>(DEFAULT_FILTERS);

  // Dynamic status and role options extracted from API response
  const [availableStatuses, setAvailableStatuses] = useState<string[]>(['active', 'inactive']);
  const [tenantRoles, setTenantRoles] = useState<TenantRole[]>([]);
  const availableRoles: RoleOption[] = useMemo(() => toActiveRoleOptions(tenantRoles), [tenantRoles]);

  // Role filter options (Task 8b): the roles a user can hold, shown by display name; the value stays the
  // role title, which /user/v1/list filters on
  useEffect(() => {
    getTenantRoles()
      .then(setTenantRoles)
      .catch(() => setTenantRoles([]));
  }, []);

  // Action menu state for row actions
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
  const [activeUser, setActiveUser] = useState<UserRowItem | null>(null);

  // Dialog state for Block, Unblock, Delete
  const [dialogType, setDialogType] = useState<UserDialogType | null>(null);
  const [selectedUserForAction, setSelectedUserForAction] = useState<UserRowItem | null>(null);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const [snackbar, setSnackbar] = useState<{
    open: boolean;
    message: string;
    severity: 'success' | 'info' | 'error';
  }>({
    open: false,
    message: '',
    severity: 'success',
  });

  // Create & Edit modal states
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);

  // The search term is sent to /user/v1/list as `search` (debounced), so it covers every user, not just this page
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(filters.search?.trim() || '');
      setPage(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [filters.search]);

  // The Organization Code filter is typed, so it is debounced like the search
  const [debouncedOrgCode, setDebouncedOrgCode] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedOrgCode(filters.organisationCode?.trim().toUpperCase() || '');
      setPage(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [filters.organisationCode]);

    // The Organization Code options are the codes held by users now. They are rebuilt from the server (not added to
  // from each page) so a code nobody holds any more after an edit drops out without a page refresh.
  const [orgCodesInUse, setOrgCodesInUse] = useState<string[]>([]);
  const loadOrgCodeOptions = useCallback(async () => {
    try {
      const { users: all } = await listUsersByRoles(
        {
          limit: ORG_CODE_SCAN_LIMIT,
          offset: 0,
          filters: { status: ['active', 'inactive'], role: 'all' },
          sort: ['createdAt', 'desc'],
        },
        []
      );
      setOrgCodesInUse(distinctSorted(all.map((u: any, i: number) => mapUserRow(u, i).organisationCode || '')));
    } catch (err: any) {
      if (err?.response?.status === 404) setOrgCodesInUse([]);
      else console.error('Could not load organisation codes:', err);
    }
  }, []);
  useEffect(() => {
    loadOrgCodeOptions();
  }, [loadOrgCodeOptions]);
  // A chosen code stays in the list even when no user holds it any more, so the dropdown can still show it
  const orgCodeOptions = useMemo(() => {
    const chosen = filters.organisationCode?.trim().toUpperCase();
    return chosen && !orgCodesInUse.includes(chosen) ? distinctSorted([...orgCodesInUse, chosen]) : orgCodesInUse;
  }, [orgCodesInUse, filters.organisationCode]);


  const latestRequest = useRef(0);
  const fetchUsers = useCallback(async () => {
    // Only the newest request may update the list, so a slower earlier response cannot overwrite it
    const requestId = ++latestRequest.current;
    setLoading(true);
    try {
      const payload: any = {
        limit: rowsPerPage,
        offset: page * rowsPerPage,
        filters: {
          status:
            filters.status && filters.status !== 'all'
              ? [filters.status.toLowerCase()]
              : ['active', 'inactive'],
          // "all" lists every role; a chosen role is sent below
          role: 'all',
        },
        sort: ['createdAt', 'desc'],
      };
      if (debouncedSearch) applySearchFilters(payload.filters, debouncedSearch);
      // Location filters use the field option values: states, city (district) and block
      applyLocationFilters(payload.filters, filters);
      if (debouncedOrgCode) payload.filters.organisationCode = debouncedOrgCode;

      // A chosen role filters by its title (one role at a time); otherwise role "all" lists every role
      const chosenRole = filters.role && filters.role !== 'all' ? filters.role : '';
      const roleTitles = chosenRole ? [chosenRole] : [];
      const { users: rawList, total: totalFromApi } = await listUsersByRoles(payload, roleTitles);
      if (requestId !== latestRequest.current) return;

      if (rawList.length > 0 || totalFromApi > 0) {
        // Collect unique statuses directly from API response
        const apiStatuses = collectUnique(rawList, (u: any) => u.status?.toLowerCase());
        if (apiStatuses.length > 0) {
          setAvailableStatuses((prev) => Array.from(new Set([...prev, ...apiStatuses])));
        }

        const mappedUsers: UserRowItem[] = rawList.map(mapUserRow);

        setUsers(mappedUsers);
    
        setTotalCount(totalFromApi || mappedUsers.length);
      } else {
        setUsers([]);
        setTotalCount(0);
      }
    } catch (err: any) {
      if (requestId !== latestRequest.current) return;
      if (err?.response?.status !== 404) {
        console.error('API fetch failed:', err);
      }
      setUsers([]);
      setTotalCount(0);
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [rowsPerPage, page, filters.role, filters.status, filters.state, filters.district, filters.block, filters.branch, debouncedOrgCode, debouncedSearch]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Search is applied by the API (see fetchUsers), so the loaded rows are shown as they are
  const displayedUsers = users;

  const handleOpenActionMenu = (event: React.MouseEvent<HTMLElement>, user: UserRowItem) => {
    setMenuAnchorEl(event.currentTarget);
    setActiveUser(user);
  };

  const handleCloseActionMenu = () => {
    setMenuAnchorEl(null);
  };

  const handleEditClick = () => {
    setMenuAnchorEl(null);
    setIsEditModalOpen(true);
  };

  const openActionDialog = (type: UserDialogType) => {
    setSelectedUserForAction(activeUser);
    setDialogType(type);
    handleCloseActionMenu();
  };

  const closeDialog = () => setDialogType(null);

  const getActionUserName = () => selectedUserForAction?.fullName || t('USERS.LIST.USER_FALLBACK');

  const updateUserStatus = (uid: string, status: string) => {
    setUsers((prev) => prev.map((u) => (u.userId === uid ? { ...u, status } : u)));
    if (activeUser?.userId === uid) {
      setActiveUser({ ...activeUser, status });
    }
  };

  const showActionError = (action: string, err: unknown) => {
    console.error(`Failed to ${action} user:`, err);
    const reason = apiErrorMessage(err);
    setSnackbar({
      open: true,
      message: reason ? `Failed to ${action} user: ${reason}` : `Failed to ${action} user. Please try again.`,
      severity: 'error',
    });
  };

  const handleConfirmBlock = async () => {
    const target = selectedUserForAction;
    setDialogType(null);
    if (!target) return;
    try {
      await blockUser(target.userId);
      setBlockedUserIds((prev) => new Set([...prev, target.userId]));
      updateUserStatus(target.userId, STATUS_BLOCKED);
      setSnackbar({
        open: true,
        message: t('USERS.LIST.BLOCKED_SUCCESS', { name: getActionUserName() }),
        severity: 'success',
      });
    } catch (err) {
      showActionError('block', err);
    }
  };

  const handleConfirmUnblock = async () => {
    const target = selectedUserForAction;
    setDialogType(null);
    if (!target) return;
    try {
      await unblockUser(target.userId);
      setBlockedUserIds((prev) => {
        const next = new Set(prev);
        next.delete(target.userId);
        return next;
      });
      updateUserStatus(target.userId, STATUS_ACTIVE);
      setSnackbar({
        open: true,
        message: t('USERS.LIST.UNBLOCKED_SUCCESS', { name: getActionUserName() }),
        severity: 'success',
      });
    } catch (err) {
      showActionError('unblock', err);
    }
  };

  const handleConfirmDelete = async () => {
    const target = selectedUserForAction;
    setDialogType(null);
    if (!target) return;
    try {
      await deleteUser(target.email);
      setUsers((prev) => prev.filter((u) => u.userId !== target.userId));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setSnackbar({
        open: true,
        message: t('USERS.LIST.DELETED_SUCCESS', { name: getActionUserName() }),
        severity: 'success',
      });
    } catch (err) {
      showActionError('delete', err);
    }
  };

  const isUserBlocked = (user: UserRowItem) =>
    blockedUserIds.has(user.userId) || isBlockedStatus(user.status);

  // Common Table Columns Definition
  const columns: ColumnDef<UserRowItem>[] = useMemo(
    () => [
      {
        id: 'fullName',
        label: t('USERS.LIST.COL_FULL_NAME'),
        labelKey: 'USERS.LIST.COL_FULL_NAME',
        minWidth: 160,
        render: (row) => (
          <Box
            sx={{ cursor: 'pointer', display: 'inline-block' }}
            onClick={() => router.push(`/users/${row.userId}`)}
          >
            <Typography
              sx={{
                fontSize: '14px',
                fontWeight: 600,
                color: NEUTRAL.ink,
                whiteSpace: 'nowrap',
                transition: 'color 0.2s',
                '&:hover': {
                  textDecoration: 'underline',
                  color: 'primary.main',
                },
              }}
            >
              {row.fullName}
            </Typography>
          </Box>
        ),
      },
      {
        id: 'phone',
        label: t('USERS.LIST.COL_PHONE'),
        labelKey: 'USERS.LIST.COL_PHONE',
        render: (row) => <Typography sx={CELL_TEXT_SX}>{row.phone || '-'}</Typography>,
      },
      {
        id: 'employeeId',
        label: t('USERS.LIST.COL_EMPLOYEE_ID'),
        labelKey: 'USERS.LIST.COL_EMPLOYEE_ID',
        render: (row) => <Typography sx={CELL_TEXT_SX}>{row.employeeId || '-'}</Typography>,
      },
      {
        id: 'organisationCode',
        label: t('USERS.LIST.COL_ORGANISATION_CODE'),
        labelKey: 'USERS.LIST.COL_ORGANISATION_CODE',
        render: (row) => <Typography sx={CELL_TEXT_SX}>{row.organisationCode || '-'}</Typography>,
      },
      {
        id: 'organisation',
        label: t('USERS.LIST.COL_ORGANISATION'),
        labelKey: 'USERS.LIST.COL_ORGANISATION',
        minWidth: 140,
        render: (row) => (
          <Typography
            sx={{ ...CELL_TEXT_SX, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}
            title={row.organisationName || undefined}
          >
            {row.organisationName || '-'}
          </Typography>
        ),
      },
      {
        id: 'email',
        label: t('USERS.LIST.COL_EMAIL'),
        labelKey: 'USERS.LIST.COL_EMAIL',
        minWidth: 180,
        render: (row) => (
          <Tooltip title={row.email} arrow placement="top">
            <Typography
              sx={{
                fontSize: '13px',
                color: '#1F2937',
                maxWidth: 200,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                display: 'block',
              }}
            >
              {row.email}
            </Typography>
          </Tooltip>
        ),
      },
      {
        id: 'role',
        label: t('USERS.LIST.COL_ROLE'),
        labelKey: 'USERS.LIST.COL_ROLE',
        render: (row) => (
          <Typography sx={{ fontSize: '13px', color: '#1F2937', fontWeight: 500, whiteSpace: 'nowrap' }}>
            {roleLabelFor(tenantRoles, row.role) || row.role}
          </Typography>
        ),
      },
      {
        id: 'stateDistrict',
        label: t('USERS.LIST.COL_STATE_DISTRICT'),
        labelKey: 'USERS.LIST.COL_STATE_DISTRICT',
        render: (row) => <Typography sx={CELL_TEXT_SX}>{row.stateDistrict}</Typography>,
      },
      {
        id: 'branch',
        label: t('USERS.LIST.COL_BRANCH'),
        labelKey: 'USERS.LIST.COL_BRANCH',
        render: (row) => <Typography sx={CELL_TEXT_SX}>{row.branch}</Typography>,
      },
      {
        id: 'status',
        label: t('USERS.LIST.COL_STATUS'),
        labelKey: 'USERS.LIST.COL_STATUS',
        render: (row) => {
          const isBlocked =
            blockedUserIds.has(row.userId) || isBlockedStatus(row.status);
          // Archived (blocked) users are inactive, which is the status the API holds for them
          const effectiveStatus = isBlocked ? 'inactive' : row.status;

          return (
            <Chip
              label={getStatusLabel(effectiveStatus, t)}
              size="small"
              sx={{
                fontSize: '11px',
                fontWeight: 600,
                borderRadius: '12px',
                height: '24px',
                px: 0.5,
                ...getStatusChipStyles(effectiveStatus),
              }}
            />
          );
        },
      },
      {
        id: 'actions',
        label: t('COMMON.ACTIONS'),
        align: 'right',
        render: (row) => (
          <IconButton
            size="small"
            aria-label={t('COMMON.ACTIONS')}
            onClick={(e) => handleOpenActionMenu(e, row)}
            sx={{
              border: '1px solid #E5E7EB',
              borderRadius: '6px',
              p: 0.4,
              color: '#6B7280',
              '&:hover': { backgroundColor: '#F9FAFB' },
            }}
          >
            <MoreHorizIcon fontSize="small" />
          </IconButton>
        ),
      },
    ],
    [t, router.locale, blockedUserIds, tenantRoles]
  );

  const actionUserName = selectedUserForAction?.fullName || t('USERS.DIALOG.FULL_NAME_FALLBACK');

  return (
    <Box sx={{ py: 1 }}>
      {/* 1. Header with Action Buttons */}
      <PageHeader
        title={t('USERS.LIST.TITLE')}
        subtitle={t('USERS.LIST.SUBTITLE')}
        actions={
          <>
            <CommonButton
              variant="secondary"
              startIcon={<FileUploadOutlinedIcon />}
              onClick={() => router.push('/users/bulk-upload')}
            >
              {t('USERS.LIST.BULK_UPLOAD')}
            </CommonButton>
            <CommonButton
              variant="primary"
              startIcon={<PersonAddAlt1Icon />}
              onClick={() => setIsCreateModalOpen(true)}
            >
              {t('USERS.LIST.CREATE_USER')}
            </CommonButton>
          </>
        }
      />

      {/* 2. Common Filter Component: SDBVHierarchyFilter with search and hierarchy */}
      <SDBVHierarchyFilter
        values={filters}
        onChange={(newFilters) => {
          setFilters(newFilters);
          setPage(0);
        }}
        showSearch={true}
        searchPlaceholder={t('USERS.LIST.SEARCH_PLACEHOLDER')}
        showStatus={true}
        statusOptions={availableStatuses}
        showRole={true}
        roleOptions={availableRoles}
        showBranch={true}
        showProgram={true}
        showOrganisationCode={true}
        organisationCodeOptions={orgCodeOptions}
        onClear={() => {
          setFilters(DEFAULT_FILTERS);
          setPage(0);
        }}
      />

      {/* 4. Common Table Component: SwadhaarDataTable */}
      <SwadhaarDataTable<UserRowItem>
        columns={columns}
        data={displayedUsers}
        keyExtractor={(row) => row.id}
        loading={loading}
        hideToolbar={true}
        page={page}
        rowsPerPage={rowsPerPage}
        totalCount={totalCount}
        onPageChange={setPage}
        onRowsPerPageChange={(newSize) => {
          setRowsPerPage(newSize);
          setPage(0);
        }}
        emptyMessage={t('USERS.LIST.EMPTY')}
      />

      {/* 5. Action Menu (View details, Edit, Block, Delete) */}
      <Menu
        anchorEl={menuAnchorEl}
        open={Boolean(menuAnchorEl)}
        onClose={handleCloseActionMenu}
        PaperProps={{
          sx: {
            width: 150,
            borderRadius: '8px',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.1)',
            border: '1px solid #E5E7EB',
            py: 0.5,
          },
        }}
      >
        <MenuItem
          onClick={() => {
            const uid = activeUser?.userId;
            handleCloseActionMenu();
            if (uid) router.push(`/users/${uid}`);
          }}
          sx={MENU_ITEM_SX}
        >
          {t('COMMON.VIEW_DETAILS')}
        </MenuItem>
        <MenuItem onClick={handleEditClick} sx={MENU_ITEM_SX}>
          {t('COMMON.EDIT')}
        </MenuItem>
        {activeUser && isUserBlocked(activeUser) ? (
          <MenuItem onClick={() => openActionDialog('unblock')} sx={MENU_ITEM_SX}>
            {t('USERS.LIST.UNBLOCK')}
          </MenuItem>
        ) : (
          <MenuItem onClick={() => openActionDialog('block')} sx={MENU_ITEM_SX}>
            {t('USERS.LIST.BLOCK')}
          </MenuItem>
        )}
      </Menu>

      {/* 6. Create User Modal */}
      <CreateUserModal
        open={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={() => {
          fetchUsers();
          loadOrgCodeOptions();
        }}
      />

      {/* 7. Edit User Modal */}
      {activeUser && (
        <CreateUserModal
          open={isEditModalOpen}
          onClose={() => {
            setIsEditModalOpen(false);
            setActiveUser(null);
          }}
          onSuccess={() => {
            fetchUsers();
             loadOrgCodeOptions();
            // The list can still hold the old values right after an edit, so it is loaded once more a moment later
               setTimeout(() => {
              fetchUsers();
              loadOrgCodeOptions();
            }, 1500);
          }}
          initialData={activeUser}
          isEdit={true}
        />
      )}

      {/* 8. Block User Dialog */}
      <CommonDialog
        open={dialogType === 'block'}
        onClose={closeDialog}
        title={t('USERS.DIALOG.BLOCK_TITLE', { name: actionUserName })}
        onConfirm={handleConfirmBlock}
        confirmLabel={t('USERS.DIALOG.BLOCK_CONFIRM')}
        confirmVariant="dark"
      >
        <Typography sx={{ fontSize: '14px', lineHeight: 1.5, mb: 2 }}>
          {t('USERS.DIALOG.BLOCK_DESCRIPTION')}
        </Typography>
        <Typography sx={{ fontSize: '14px', lineHeight: 1.5 }}>{t('USERS.DIALOG.BLOCK_LOGIN_NOTE')}</Typography>
      </CommonDialog>

      {/* 9. Unblock User Dialog */}
      <CommonDialog
        open={dialogType === 'unblock'}
        onClose={closeDialog}
        title={t('USERS.DIALOG.UNBLOCK_TITLE', { name: actionUserName })}
        onConfirm={handleConfirmUnblock}
        confirmLabel={t('USERS.DIALOG.UNBLOCK_CONFIRM')}
        confirmVariant="dark"
      >
        <Typography sx={{ fontSize: '14px', lineHeight: 1.5 }}>{t('USERS.DIALOG.UNBLOCK_DESCRIPTION')}</Typography>
      </CommonDialog>

      {/* 10. Delete User Dialog */}
      <CommonDialog
        open={dialogType === 'delete'}
        onClose={closeDialog}
        title={t('USERS.DIALOG.DELETE_TITLE', { name: actionUserName })}
        onConfirm={handleConfirmDelete}
        confirmLabel={t('USERS.DIALOG.DELETE_CONFIRM')}
        confirmVariant="danger"
      >
        <Typography sx={{ fontSize: '14px', lineHeight: 1.5, mb: 2 }}>
          {t('USERS.DIALOG.DELETE_DESCRIPTION')}
        </Typography>
        {/* Shaded retention box */}
        <Box
          sx={{
            backgroundColor: '#F4F4F5',
            border: '1px solid #E4E4E7',
            borderRadius: '8px',
            px: 2,
            py: 1.5,
          }}
        >
          <Typography sx={{ fontSize: '13.5px', color: '#52525B' }}>{t('USERS.DIALOG.DELETE_RETENTION')}</Typography>
        </Box>
      </CommonDialog>

      {/* Snackbar feedback */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={3000}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
          severity={snackbar.severity}
          sx={{ width: '100%', borderRadius: '8px' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

export const getStaticProps = async ({ locale }: { locale: string }) => {
  return {
    props: {
      ...(await serverSideTranslations(locale || 'en', ['common'], nextI18NextConfig as any, ['en', 'mr', 'hi'])),
    },
  };
};
