import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { displayLastName } from '@/utils/userName';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Box, Typography, Button, Chip, Card, Grid, CircularProgress, Breadcrumbs, Link as MuiLink, IconButton, Tooltip, LinearProgress, Dialog, DialogTitle, DialogContent, DialogActions, Snackbar, Alert, MenuItem } from '@mui/material';
import SearchSelect from '@/components/common/SearchSelect';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import RemoveCircleOutlineOutlinedIcon from '@mui/icons-material/RemoveCircleOutlineOutlined';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../next-i18next.config.js';
import { apiErrorMessage, runWithConcurrency } from '@/utils/concurrency';
import { getUserCourseProgress, UserCourseProgress } from '@/services/CourseService';
import {
  getUserDetailsInfo,
  blockUser,
  unblockUser,
  deleteUser,
  getTenantRoles,
  roleLabelFor,
  TenantRole,
   resendWelcomeEmail,
} from '@/services/UserService';
import { useGroupRoleLabels } from '@/hooks/useGroupRoleLabels';
import CreateUserModal from '@/components/common/CreateUserModal';
import SendNotificationDialog from '@/components/common/SendNotificationDialog';
import { sendInAppNotification } from '@/services/NotificationService';
// import SupportSignInDialog from '@/components/support/SupportSignInDialog';
import { learnerAppUrl, startSupportSession, supportSignInLink } from '@/services/SupportService';
import { readUserLocation, resolveLocationLabels, UserLocation } from '@/utils/userLocation';
import { AddToGroupDialog, AddAsReviewerDialog, UserGroup } from '@/components/common/UserGroupDialogs';
import {
  bulkCreateCohortMembers,
  setCohortMemberRole,
  toCohortRoleCode,
  CohortRoleCode,
  getMembershipId,
  isCurrentMember,
  removeUsersFromCohorts,
  getCohortMemberListApplication,
  getCohortSearch,
  getMemberRows,
} from '@/services/CohortService';

const EMPTY_PARSED_USER = {
  fullName: '-',
  initials: 'U',
  email: '-',
  phone: '-',
  empId: '-',
  organisationCode: '-',
  organisationName: '-',
  gender: '-',
  state: '-',
  district: '-',
  branch: '-',
  stateValue: '',
  districtValue: '',
  blockValue: '',
  branchOther: '',
  program: '-',
  role: '-',
  status: 'active',
};

const getQueryParam = (value: string | string[] | undefined): string => {
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? value[0] : '';
};

const trimmedOrEmpty = (value?: string | number | null): string => (value ? String(value).trim() : '');

const BRANCH_LABEL_HINTS = ['university', 'college', 'branch', 'line 1', 'line 2'];
const PROGRAM_LABEL_HINTS = ['field(s) of study', 'field of study', 'course', 'level of education'];

interface LocationFields {
  state: string;
  district: string;
  branch: string;
  program: string;
}

/** Returns the trimmed string value of a custom field, or '' when it has none. */
const customFieldValue = (cf: any): string => {
  const rawVal = cf.value ?? cf.code;
  const val = Array.isArray(rawVal) ? rawVal[0] : rawVal;
  return typeof val === 'string' ? val.trim() : '';
};

/** Fills empty location fields from the user's custom fields (first match wins). */
const fillLocationFromCustomFields = (initial: LocationFields, customFields: any[]): LocationFields => {
  const result = { ...initial };
  for (const cf of customFields) {
    const label = (cf.label || cf.name || '').toLowerCase();
    const value = customFieldValue(cf);
    if (!value) continue;
    if (!result.state && label.includes('state')) result.state = value;
    if (!result.district && (label === 'city' || label === 'district')) result.district = value;
    if (!result.branch && BRANCH_LABEL_HINTS.some((hint) => label.includes(hint)) && !value.startsWith('http')) {
      result.branch = value;
    }
    if (!result.program && (label === 'program' || PROGRAM_LABEL_HINTS.some((hint) => label.includes(hint)))) {
      result.program = value;
    }
  }
  return result;
};

const getCustomFields = (userData: any): any[] => {
  if (Array.isArray(userData.customFields)) return userData.customFields;
  if (Array.isArray(userData.customField)) return userData.customField;
  return [];
};

const getInitials = (firstName: string, lastName: string, username?: string): string => {
  const firstInitial = firstName.charAt(0) || username?.charAt(0) || 'U';
  return (firstInitial + lastName.charAt(0)).toUpperCase();
};

const parseUserDetails = (userData: any) => {
  if (!userData) return EMPTY_PARSED_USER;

  const fn = trimmedOrEmpty(userData.firstName);
  const mn = trimmedOrEmpty(userData.middleName);
  const ln = displayLastName(fn, mn, trimmedOrEmpty(userData.lastName));
  const fullName = [fn, mn, ln].filter(Boolean).join(' ') || userData.name || userData.username || '-';
  const role = userData.role || userData.tenantData?.[0]?.roleName || '-';
  const gender = userData.gender ? userData.gender.charAt(0).toUpperCase() + userData.gender.slice(1) : '-';

  const location = fillLocationFromCustomFields(
    {
      state: trimmedOrEmpty(userData.state),
      district: trimmedOrEmpty(userData.district) || trimmedOrEmpty(userData.city),
      branch: trimmedOrEmpty(userData.branch),
      program: trimmedOrEmpty(userData.program),
    },
    getCustomFields(userData)
  );

  const stored = readUserLocation(userData);

  return {
    stateValue: stored.state,
    districtValue: stored.district,
    blockValue: stored.block,
    branchOther: stored.branchOther || '',
    fullName,
    initials: getInitials(fn, ln, userData.username),
    email: userData.email || userData.username || '-',
    phone: userData.mobile || userData.phone || '-',
    // Employee ID and Organization have their own columns; the username is never shown as the Employee ID
    empId: trimmedOrEmpty(userData.employeeId) || '-',
    organisationCode: trimmedOrEmpty(userData.organisationCode) || '-',
    organisationName: trimmedOrEmpty(userData.organisationName) || '-',
    gender,
    state: stored.state || location.state || userData.currentCountry || userData.country || '-',
    district: stored.district || location.district || '-',
    // An "Other" branch is typed text, so it is shown as is and wins over a dropdown branch left from before
    branch: stored.branchOther || stored.block || location.branch || '-',
    program: location.program || role,
    role,
    status: (userData.status || 'active').toLowerCase(),
  };
};

const dashToEmpty = (value: string): string => (value === '-' ? '' : value);

/** Maps the parsed profile to CreateUserModal's edit prefill shape ('-' placeholders become ''). */
const toEditInitialData = (userId: string, parsedUser: typeof EMPTY_PARSED_USER) => ({
  userId,
  fullName: dashToEmpty(parsedUser.fullName),
  email: dashToEmpty(parsedUser.email),
  phone: dashToEmpty(parsedUser.phone),
  employeeId: dashToEmpty(parsedUser.empId),
  organisationCode: dashToEmpty(parsedUser.organisationCode),
  organisationName: dashToEmpty(parsedUser.organisationName),
  gender: dashToEmpty(parsedUser.gender),
  role: parsedUser.role,
  // The stored option values (ids), so the edit dialog can select them in its state, district and block lists
  state: parsedUser.stateValue || dashToEmpty(parsedUser.state),
  district: parsedUser.districtValue || dashToEmpty(parsedUser.district),
  branch: parsedUser.blockValue || dashToEmpty(parsedUser.branch),
  branchOther: parsedUser.branchOther,
  program: dashToEmpty(parsedUser.program),
  status: parsedUser.status,
});

const DARK_CONFIRM_COLORS = { backgroundColor: '#18181B', hover: '#27272A' };
const DANGER_CONFIRM_COLORS = { backgroundColor: '#9F1239', hover: '#881337' };

const DialogText: React.FC<{ mb: number; children: React.ReactNode }> = ({ mb, children }) => (
  <Typography sx={{ fontSize: '14px', color: '#4B5563', lineHeight: 1.5, mb }}>{children}</Typography>
);

interface UserActionDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  titleMb?: number;
  confirmLabel: string;
  confirmColors: { backgroundColor: string; hover: string };
  onConfirm: () => void;
  children: React.ReactNode;
}

/** Confirmation dialog used for the block / unblock / delete user actions. */
const UserActionDialog: React.FC<UserActionDialogProps> = ({
  open,
  onClose,
  title,
  titleMb = 2,
  confirmLabel,
  confirmColors,
  onConfirm,
  children,
}) => (
  <Dialog
    open={open}
    onClose={onClose}
    PaperProps={{
      sx: {
        width: '100%',
        maxWidth: '520px',
        borderRadius: '16px',
        p: 3,
        backgroundColor: '#FFFFFF',
        boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
      },
    }}
  >
    <Typography variant="h6" sx={{ fontSize: '18px', fontWeight: 700, color: '#111827', mb: titleMb }}>
      {title}
    </Typography>
    {children}
    <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.5 }}>
      <Button
        variant="outlined"
        onClick={onClose}
        sx={{
          textTransform: 'none',
          borderRadius: '8px',
          fontSize: '13px',
          fontWeight: 500,
          color: '#374151',
          borderColor: '#D1D5DB',
          backgroundColor: '#FFFFFF',
          px: 2.2,
          py: 0.8,
          '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
        }}
      >
        Cancel
      </Button>
      <Button
        variant="contained"
        onClick={onConfirm}
        sx={{
          textTransform: 'none',
          borderRadius: '8px',
          fontSize: '13px',
          fontWeight: 600,
          backgroundColor: confirmColors.backgroundColor,
          color: '#FFFFFF',
          px: 2.4,
          py: 0.8,
          boxShadow: 'none',
          '&:hover': { backgroundColor: confirmColors.hover, boxShadow: 'none' },
        }}
      >
        {confirmLabel}
      </Button>
    </Box>
  </Dialog>
);

export default function UserDetailsPage() {
  const router = useRouter();
  const { t } = useTranslation('common');
  const { id } = router.query;
  const userId = getQueryParam(id);

  const [loading, setLoading] = useState<boolean>(true);
  const [userData, setUserData] = useState<any>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [isNotifyOpen, setIsNotifyOpen] = useState<boolean>(false);

  // Modal & Feedback states
  const [feedback, setFeedback] = useState<{
    open: boolean;
    message: string;
    severity: 'success' | 'info' | 'error';
  }>({
    open: false,
    message: '',
    severity: 'info',
  });

  const [dialogType, setDialogType] = useState<'block' | 'unblock' | 'delete' | 'remove_group' | 'remove_review' | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    actionType: 'delete' | 'block' | 'unblock' | 'remove_group' | 'remove_review';
  }>({
    open: false,
    title: '',
    description: '',
    actionType: 'block',
  });

  const fetchUserDetails = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await getUserDetailsInfo(userId);
      const user = res?.result?.userData || res?.userData || res;
      setUserData(user);
    } catch (err) {
      console.error('Failed to load user details:', err);
      setUserData(null);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) {
      fetchUserDetails();
    }
  }, [userId, fetchUserDetails]);

  // Extract parsed fields from userData
  const baseParsedUser = useMemo(() => parseUserDetails(userData), [userData]);

  // The record stores option ids (e.g. state "4"); show their names
  const [locationNames, setLocationNames] = useState<UserLocation | null>(null);
  useEffect(() => {
    setLocationNames(null);
    const { stateValue, districtValue, blockValue, branchOther } = baseParsedUser;
    if (!stateValue) return;
    let cancelled = false;
    // An "Other" branch needs no lookup; an empty block keeps it as the shown branch
    resolveLocationLabels({ state: stateValue, district: districtValue, block: branchOther ? '' : blockValue })
      .then((names) => { if (!cancelled) setLocationNames(names); })
      .catch((e) => console.error('Failed to resolve location names:', e));
    return () => { cancelled = true; };
  }, [baseParsedUser]);

  const parsedUser = useMemo(
    () =>
      locationNames
        ? {
          ...baseParsedUser,
          state: locationNames.state || baseParsedUser.state,
          district: locationNames.district || baseParsedUser.district,
          branch: locationNames.block || baseParsedUser.branch,
        }
        : baseParsedUser,
    [baseParsedUser, locationNames]
  );

  // Groups the user belongs to: from the cohort member list, falling back to what the user record carries
  const [userGroups, setUserGroups] = useState<UserGroup[]>([]);
  // Task 8b: display names of the user's own role and of the group roles, from the role API
  const [tenantRoles, setTenantRoles] = useState<TenantRole[]>([]);
  useEffect(() => {
    getTenantRoles()
      .then(setTenantRoles)
      .catch(() => setTenantRoles([]));
  }, []);
  const roleLabel = roleLabelFor(tenantRoles, parsedUser.role) || parsedUser.role;
  const groupRoleLabels = useGroupRoleLabels();
  const [groupReviewers, setGroupReviewers] = useState<Array<{ id: string; name: string; group: string }>>([]);
  const [addGroupOpen, setAddGroupOpen] = useState(false);
  const [groupToRemove, setGroupToRemove] = useState<UserGroup | null>(null);
  const [addReviewOpen, setAddReviewOpen] = useState(false);
  const [courseProgress, setCourseProgress] = useState<UserCourseProgress[]>([]);
  const [progressLoading, setProgressLoading] = useState(true);

  const loadGroups = useCallback(async () => {
    if (!userId) return;
    // The member list cannot be filtered by user, so each group's members are checked for this user
    const mine: UserGroup[] = [];
    const reviewers: Array<{ id: string; name: string; group: string }> = [];
    try {
      const search = await getCohortSearch({
        limit: 200,
        offset: 0,
        filters: { status: ['active', 'draft', 'inactive'] },
      });
      const all: any[] = search?.result?.results?.cohortDetails || [];
      await runWithConcurrency(all, 5, async (g) => {
        try {
          const res = await getCohortMemberListApplication({
            limit: 1000,
            offset: 0,
            filters: { cohortId: [g.cohortId] },
          });
          const rows = getMemberRows(res).filter(isCurrentMember);
          const me = rows.find((m: any) => (m.userId || m.id) === userId);
          if (!me) return;
          mine.push({
            cohortId: g.cohortId,
            name: g.name,
            role: me.role,
            cohortRoleCode: toCohortRoleCode(me.cohortRoleCode),
            membershipId: getMembershipId(me),
          });
          // Reviewers of this user: only in groups where this user is a Learner
          if (toCohortRoleCode(me.cohortRoleCode) !== 'learner') return;
          rows
            .filter((m: any) => toCohortRoleCode(m.cohortRoleCode) === 'reviewer' && (m.userId || m.id) !== userId)
            .forEach((m: any) => {
              const name = [m.firstName, m.lastName].filter(Boolean).join(' ') || m.name || m.username || '-';
              reviewers.push({ id: m.userId || m.id, name, group: g.name });
            });
        } catch (e) {
          console.error('Failed to load members of group:', g.name, e);
        }
      });
    } catch (e) {
      console.error('Failed to load user groups:', e);
    }
    const sortedGroups = [...mine];
    sortedGroups.sort((x, y) => x.name.localeCompare(y.name));
    setUserGroups(sortedGroups);
    setGroupReviewers(reviewers);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    setProgressLoading(true);
    getUserCourseProgress(userId)
      .then(setCourseProgress)
      .catch((e) => {
        console.error('Failed to load learning progress:', e);
        setCourseProgress([]);
      })
      .finally(() => setProgressLoading(false));
  }, [userId]);

  useEffect(() => {
    if (userId) loadGroups();
  }, [userId, loadGroups]);

  const handleAddToGroup = async (groups: UserGroup[]) => {
    // Joins as a Learner; the role in each group can then be changed on the Groups card
    await bulkCreateCohortMembers({ userId: [userId], cohortId: groups.map((g) => g.cohortId), cohortRoleCode: 'learner', status: 'active' });
    setFeedback({ open: true, message: t('USERS.DETAIL.MSG_ADDED', { name: parsedUser.fullName, groups: groups.map((g) => g.name).join(', ') }), severity: 'success' });
    setAddGroupOpen(false);
    loadGroups();
  };

  // Task 18: changes the user's role in one group; their own role stays as it is
  const [savingGroupRole, setSavingGroupRole] = useState<string | null>(null);
  const handleGroupRoleChange = async (group: UserGroup, code: CohortRoleCode) => {
    if (!group.membershipId || code === group.cohortRoleCode) return;
    setSavingGroupRole(group.cohortId);
    try {
      await setCohortMemberRole(group.membershipId, code);
      setUserGroups((prev) => prev.map((g) => (g.cohortId === group.cohortId ? { ...g, cohortRoleCode: code } : g)));
      setFeedback({ open: true, message: t('USERS.DETAIL.MSG_GROUP_ROLE_CHANGED', { name: parsedUser.fullName, role: groupRoleLabels[code], group: group.name }), severity: 'success' });
    } catch (e: any) {
      console.error('Failed to change group role:', e);
      setFeedback({ open: true, message: e?.response?.data?.params?.errmsg || e?.message || t('USERS.DETAIL.MSG_GROUP_ROLE_FAILED'), severity: 'error' });
    } finally {
      setSavingGroupRole(null);
    }
  };
 // Task 18: makes the user a Reviewer in the picked groups. A member gets their group role changed; anyone else
  // joins as Reviewer (cohort member bulkCreate with members[] + cohortRoleCode). Their own role is not touched.
  const handleAddAsReviewer = async (groups: UserGroup[]) => {
    const current = new Map(userGroups.map((g) => [g.cohortId, g]));
    const toChange = groups.filter((g) => current.get(g.cohortId)?.membershipId);
    const toEnrol = groups.filter((g) => !current.get(g.cohortId)?.membershipId);
    const failures: string[] = [];
    for (const g of toChange) {
      try {
        await setCohortMemberRole(current.get(g.cohortId)!.membershipId as string, 'reviewer');
      } catch (e) {
        failures.push(`${g.name}: ${apiErrorMessage(e) || t('USERS.DETAIL.MSG_GROUP_ROLE_FAILED')}`);
      }
    }
    if (toEnrol.length > 0) {
      try {
        const res = await bulkCreateCohortMembers({
          cohortId: toEnrol.map((g) => g.cohortId),
          members: [{ userId, cohortRoleCode: 'reviewer' }],
          status: 'active',
        });
        const errors = Array.isArray(res?.result?.errors) ? res.result.errors.map(String) : [];
        failures.push(...errors);
      } catch (e) {
        failures.push(...toEnrol.map((g) => `${g.name}: ${apiErrorMessage(e) || t('USERS.DETAIL.MSG_ADD_AS_REVIEWER_FAILED')}`));
      }
    }
    await loadGroups();
    const saved = Math.max(groups.length - failures.length, 0);
    if (failures.length === 0) {
      setFeedback({ open: true, message: t('USERS.DETAIL.MSG_ADDED_AS_REVIEWER', { name: parsedUser.fullName, groups: groups.map((g) => g.name).join(', ') }), severity: 'success' });
      setAddReviewOpen(false);
    } else if (saved === 0) {
      // Keeps the dialog open with the reason
      throw new Error(failures.slice(0, 2).join('; ') || t('USERS.DETAIL.MSG_ADD_AS_REVIEWER_FAILED'));
    } else {
      setFeedback({
        open: true,
        message: t('USERS.DETAIL.MSG_ADD_AS_REVIEWER_PARTIAL', { name: parsedUser.fullName, saved, total: groups.length, errors: failures.slice(0, 2).join('; ') }),
        severity: 'error',
      });
      setAddReviewOpen(false);
    }
  };
// Support sign-in: an admin signs in as this user (read only, logged). Not offered for admin accounts or for yourself;
  // the server checks the same rules and the support.access privilege.
  const [supportOpen, setSupportOpen] = useState(false);
  // Dialog is commented out: start the support session directly (same flow/redirect as the dialog, default reason/ticket)
  const handleDirectSupportSignIn = async () => {
    if (!learnerAppUrl()) {
      setFeedback({ open: true, message: t('SUPPORT.ERRORS.APP_URL_MISSING'), severity: 'error' });
      return;
    }
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const started = await startSupportSession(userId, 'Support sign-in as user', 'N/A');
      if (tab) tab.location.href = supportSignInLink(started.code);
      else window.open(supportSignInLink(started.code), '_blank');
      setFeedback({ open: true, message: t('SUPPORT.MSG_STARTED', { name: parsedUser.fullName }), severity: 'success' });
    } catch (err) {
      tab?.close();
      setFeedback({ open: true, message: t('SUPPORT.ERRORS.START_FAILED'), severity: 'error' });
    }
  };
  const canSupportSignIn =
    Boolean(userId) && userId !== (typeof window !== 'undefined' ? localStorage.getItem('userId') : '') && !/admin/i.test(parsedUser.role || '');
  // Task 30: sends the welcome email again; needs an email address on the account
  const [resendingWelcome, setResendingWelcome] = useState(false);
  const userEmail = typeof userData?.email === 'string' && userData.email.includes('@') ? userData.email.trim() : '';
  const handleResendWelcome = async () => {
    if (!userEmail) return;
    setResendingWelcome(true);
    try {
      await resendWelcomeEmail(userId);
      setFeedback({ open: true, message: t('USERS.DETAIL.MSG_WELCOME_SENT', { email: userEmail }), severity: 'success' });
    } catch (e) {
      console.error('Failed to resend the welcome email:', e);
      setFeedback({ open: true, message: apiErrorMessage(e) || t('USERS.DETAIL.MSG_WELCOME_FAILED'), severity: 'error' });
    } finally {
      setResendingWelcome(false);
    }
  };

  const handleRemoveFromGroup = async (group: UserGroup) => {
    await removeUsersFromCohorts([userId], [group.cohortId]);
    setFeedback({ open: true, message: t('USERS.DETAIL.MSG_REMOVED', { name: parsedUser.fullName, group: group.name }), severity: 'success' });
    loadGroups();
  };

  const userCohorts = userGroups;

  const handleStatusChange = async (status: 'blocked' | 'active', verb: 'block' | 'unblock') => {
    try {
      await (status === 'blocked' ? blockUser(userId) : unblockUser(userId));
      setUserData((prev: any) => ({ ...prev, status: status === 'blocked' ? 'inactive' : status }));
      setFeedback({ open: true, message: verb === 'block' ? t('USERS.DETAIL.MSG_BLOCKED', { name: parsedUser.fullName }) : t('USERS.DETAIL.MSG_UNBLOCKED', { name: parsedUser.fullName }), severity: 'success' });
      fetchUserDetails();
    } catch (e) {
      console.error(`Failed to ${verb} user:`, e);
      setFeedback({ open: true, message: verb === 'block' ? t('USERS.DETAIL.MSG_BLOCK_FAILED') : t('USERS.DETAIL.MSG_UNBLOCK_FAILED'), severity: 'error' });
    }
    setDialogType(null);
  };

  const handleDeleteUser = async () => {
    try {
      await deleteUser(parsedUser.email);
      setFeedback({ open: true, message: t('USERS.DETAIL.MSG_DELETED', { name: parsedUser.fullName }), severity: 'success' });
      router.push('/users');
    } catch (e) {
      console.error('Failed to delete user:', e);
      const reason = apiErrorMessage(e);
      setFeedback({ open: true, message: reason ? t('USERS.DETAIL.MSG_DELETE_FAILED_REASON', { reason }) : t('USERS.DETAIL.MSG_DELETE_FAILED'), severity: 'error' });
    }
    setDialogType(null);
  };

  const genderKey = parsedUser.gender.toLowerCase();
  const genderLabel = ['male', 'female'].includes(genderKey) ? t(`USERS.FORM.GENDER_${genderKey.toUpperCase()}`) : parsedUser.gender;

  if (loading) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', py: 12 }}>
        <CircularProgress size={36} sx={{ color: 'primary.main', mb: 2 }} />
        <Typography sx={{ fontSize: '14px', color: '#6B7280' }}>{t('USERS.DETAIL.LOADING')}</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ py: 1.5, px: { xs: 1, md: 2 } }}>
      {/* 1. Breadcrumbs Bar */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 2.5,
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Breadcrumbs
          separator={<NavigateNextIcon fontSize="small" sx={{ color: '#9CA3AF' }} />}
          aria-label={t('USERS.DETAIL.BREADCRUMB_ARIA')}
          sx={{ fontSize: '13px' }}
        >
          <MuiLink
            underline="hover"
            color="inherit"
            onClick={() => router.push('/users')}
            sx={{ cursor: 'pointer', color: '#6B7280', '&:hover': { color: 'primary.main' } }}
          >
            {t('USERS.DETAIL.BREADCRUMB_PEOPLE')}
          </MuiLink>
          <MuiLink
            underline="hover"
            color="inherit"
            onClick={() => router.push('/users')}
            sx={{ cursor: 'pointer', color: '#6B7280', '&:hover': { color: 'primary.main' } }}
          >
            {t('USERS.DETAIL.BREADCRUMB_USERS')}
          </MuiLink>
          <Typography sx={{ color: '#111827', fontWeight: 600, fontSize: '13px' }}>
            {parsedUser.email}
          </Typography>
        </Breadcrumbs>

        {/* <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              backgroundColor: '#FFFFFF',
              border: '1px solid #E5E7EB',
              borderRadius: '20px',
              py: 0.4,
              px: 1.5,
            }}
          >
            <Box
              sx={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                backgroundColor: '#111827',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '11px',
                fontWeight: 600,
              }}
            >
              SA
            </Box>
            <Box>
              <Typography sx={{ fontSize: '12px', fontWeight: 600, color: '#111827', lineHeight: 1.2 }}>
                Admin
              </Typography>
              <Typography sx={{ fontSize: '10px', color: '#6B7280', lineHeight: 1 }}>
                Super Admin
              </Typography>
            </Box>
          </Box>
        </Box> */}
      </Box>

      {/* 2. Top User Card Matching Image 2 */}
      <Card
        sx={{
          borderRadius: '12px',
          border: '1px solid #E5E7EB',
          boxShadow: 'none',
          backgroundColor: '#FFFFFF',
          p: 2.5,
          mb: 3,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 2,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {/* Avatar Pill / Circle */}
            <Box
              sx={{
                width: 52,
                height: 52,
                borderRadius: '10px',
                backgroundColor: '#F3F4F6',
                border: '1px solid #E5E7EB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#374151',
                fontSize: '18px',
                fontWeight: 700,
              }}
            >
              {parsedUser.initials}
            </Box>

            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.4 }}>
                <Typography variant="h6" sx={{ fontWeight: 700, color: '#111827', fontSize: '20px' }}>
                  {parsedUser.fullName}
                </Typography>

                <Chip
                  label={parsedUser.status === 'active' ? t('USERS.DETAIL.STATUS_ACTIVE') : parsedUser.status.toUpperCase()}
                  size="small"
                  sx={{
                    backgroundColor: parsedUser.status === 'active' ? '#ECFDF5' : '#F3F4F6',
                    color: parsedUser.status === 'active' ? '#047857' : '#4B5563',
                    fontWeight: 600,
                    fontSize: '11px',
                    borderRadius: '6px',
                    height: '22px',
                  }}
                />

                <Chip
                  label={roleLabel}
                  size="small"
                  sx={{
                    backgroundColor: '#F3F4F6',
                    color: '#374151',
                    fontWeight: 600,
                    fontSize: '11px',
                    borderRadius: '6px',
                    height: '22px',
                  }}
                />
              </Box>

              <Typography variant="body2" sx={{ color: '#6B7280', fontSize: '13px' }}>
                {[parsedUser.email, parsedUser.empId !== '-' ? parsedUser.empId : '', parsedUser.organisationCode !== '-' ? parsedUser.organisationCode : '']
                  .filter(Boolean)
                  .join(' · ')}{' '}
                · {parsedUser.state}, {parsedUser.district} · {parsedUser.branch}
              </Typography>
            </Box>
          </Box>

          {/* Action Buttons matching Image 2 */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
             {canSupportSignIn && (
              <Button
                variant="outlined"
                size="small"
                // onClick={() => setSupportOpen(true)}
                onClick={handleDirectSupportSignIn}
                sx={{
                  textTransform: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: '#374151',
                  borderColor: '#D1D5DB',
                  backgroundColor: '#FFFFFF',
                  '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
                }}
              >
                {t('SUPPORT.SIGN_IN_AS')}
              </Button>
            )}
            <Button
              variant="outlined"
              size="small"
              onClick={() => setIsNotifyOpen(true)}
              sx={{
                textTransform: 'none',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 500,
                color: '#374151',
                borderColor: '#D1D5DB',
                backgroundColor: '#FFFFFF',
                '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
              }}
            >
              {t('USERS.DETAIL.BTN_SEND_NOTIFICATION')}
            </Button>
       {/* <Tooltip title={userEmail ? '' : t('USERS.DETAIL.RESEND_WELCOME_NO_EMAIL')}>
              <span>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={handleResendWelcome}
                  disabled={!userEmail || resendingWelcome}
                  startIcon={resendingWelcome ? <CircularProgress size={14} color="inherit" /> : undefined}
                  sx={{
                    textTransform: 'none',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: '#374151',
                    borderColor: '#D1D5DB',
                    backgroundColor: '#FFFFFF',
                    '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
                  }}
                >
                  {t('USERS.DETAIL.BTN_RESEND_WELCOME')}
                </Button>
              </span>
            </Tooltip> */}
            <Button
              variant="outlined"
              size="small"
              onClick={() => setIsEditModalOpen(true)}
              sx={{
                textTransform: 'none',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 500,
                color: '#374151',
                borderColor: '#D1D5DB',
                backgroundColor: '#FFFFFF',
                '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
              }}
            >
              {t('USERS.DETAIL.BTN_EDIT')}
            </Button>

            {parsedUser.status === 'blocked' || parsedUser.status === 'inactive' ? (
              <Button
                variant="outlined"
                size="small"
                onClick={() => setDialogType('unblock')}
                sx={{
                  textTransform: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: '#374151',
                  borderColor: '#D1D5DB',
                  backgroundColor: '#FFFFFF',
                  '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
                }}
              >
                {t('USERS.DETAIL.BTN_RESTORE')}
              </Button>
            ) : (
              <Button
                variant="outlined"
                size="small"
                onClick={() => setDialogType('block')}
                sx={{
                  textTransform: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: '#374151',
                  borderColor: '#D1D5DB',
                  backgroundColor: '#FFFFFF',
                  '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#9CA3AF' },
                }}
              >
                {t('USERS.DETAIL.BTN_ARCHIVE')}
              </Button>
            )}

            {/* <Button
              variant="outlined"
              size="small"
              onClick={() => setDialogType('delete')}
              sx={{
                textTransform: 'none',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 500,
                color: '#E11D48',
                borderColor: '#FECDD3',
                backgroundColor: '#FFFFFF',
                '&:hover': { backgroundColor: '#FFF1F2', borderColor: '#FDA4AF' },
              }}
            >
              Delete
            </Button> */}
          </Box>
        </Box>
      </Card>

      {/* 3. Two-Column Grid Matching Image 2 */}
      <Grid container spacing={2.5}>
        {/* Left Column: Profile, Location & Program, Role */}
        <Grid item xs={12} md={6}>
          {/* Card 1: Profile */}
          <Card
            sx={{
              borderRadius: '12px',
              border: '1px solid #E5E7EB',
              boxShadow: 'none',
              backgroundColor: '#FFFFFF',
              p: 2.5,
              mb: 2.5,
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#111827' }}>
                {t('USERS.DETAIL.CARD_PROFILE')}
              </Typography>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8 }}>
              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.LBL_FULL_NAME')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.fullName}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.LBL_EMAIL')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.email}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.LBL_PHONE')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.phone}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.FORM.EMPLOYEE_ID')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.empId}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.FORM.ORGANISATION_CODE')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.organisationCode}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.FORM.ORGANISATION_NAME')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.organisationName}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.GENDER')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {genderLabel}
                </Typography>
              </Box>
            </Box>
          </Card>

          {/* Card 2: Location and program */}
          <Card
            sx={{
              borderRadius: '12px',
              border: '1px solid #E5E7EB',
              boxShadow: 'none',
              backgroundColor: '#FFFFFF',
              p: 2.5,
              mb: 2.5,
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#111827' }}>
                {t('USERS.DETAIL.CARD_LOCATION')}
              </Typography>

            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8 }}>
              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.STATE')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.state}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.DISTRICT')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.district}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.BRANCH')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.branch}
                </Typography>
              </Box>

              {/* <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>Program</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {parsedUser.program}
                </Typography>
              </Box> */}
            </Box>
          </Card>

          {/* Card 3: Role */}
          <Card
            sx={{
              borderRadius: '12px',
              border: '1px solid #E5E7EB',
              boxShadow: 'none',
              backgroundColor: '#FFFFFF',
              p: 2.5,
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#111827' }}>
                {t('USERS.DETAIL.CARD_ROLE')}
              </Typography>

            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8 }}>
              <Box sx={{ display: 'flex' }}>
                <Typography sx={{ width: 140, fontSize: '13px', color: '#6B7280' }}>{t('USERS.DETAIL.ROLE')}</Typography>
                <Typography sx={{ fontSize: '13px', color: '#111827', fontWeight: 500 }}>
                  {roleLabel}
                </Typography>
              </Box>


            </Box>
          </Card>
        </Grid>

        {/* Right Column: Groups, Reviews, Learning Progress */}
        <Grid item xs={12} md={6}>
          {/* Card 4: Groups */}
          <Card
            sx={{
              borderRadius: '12px',
              border: '1px solid #E5E7EB',
              boxShadow: 'none',
              backgroundColor: '#FFFFFF',
              p: 2.5,
              mb: 2.5,
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#111827' }}>
                {t('USERS.DETAIL.CARD_GROUPS')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => setAddReviewOpen(true)}
                  sx={{
                    textTransform: 'none',
                    fontSize: '12px',
                    borderRadius: '6px',
                    borderColor: '#D1D5DB',
                    color: '#374151',
                  }}
                >
                  {t('USERS.DETAIL.BTN_ADD_AS_REVIEWER')}
                </Button>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setAddGroupOpen(true)}
                sx={{
                  textTransform: 'none',
                  fontSize: '12px',
                  borderRadius: '6px',
                  borderColor: '#D1D5DB',
                  color: '#374151',
                }}
              >
                {t('USERS.DETAIL.BTN_ADD_TO_GROUP')}
              </Button>
                </Box>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              {userCohorts.length > 0 ? (
                userCohorts.map((c: any) => (
                  <Box
                    key={c.cohortId || c.name || c.cohortName}
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      py: 0.8,
                      borderBottom: '1px solid #F3F4F6',
                    }}
                  >
                    <Typography
                      sx={{
                        fontSize: '13px',
                        fontWeight: 600,
                        color: 'primary.main',
                        cursor: 'pointer',
                        '&:hover': { textDecoration: 'underline' },
                      }}
                      onClick={() => router.push(`/cohorts/${c.cohortId}`)}
                    >
                      {c.name || c.cohortName || t('USERS.DETAIL.GROUP')}
                    </Typography>

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      {/* Role in this group (Learner / Reviewer); the user's own role is not changed */}
                      <SearchSelect
                        size="small"
                        value={c.cohortRoleCode || 'learner'}
                        disabled={!c.membershipId || savingGroupRole === c.cohortId}
                        onChange={(e) => handleGroupRoleChange(c, e.target.value as CohortRoleCode)}
                        inputProps={{ 'aria-label': t('USERS.DETAIL.GROUP_ROLE_ARIA', { group: c.name || t('USERS.DETAIL.GROUP') }) }}
                        sx={{ fontSize: '11.5px', minWidth: 100, '& .MuiSelect-select': { py: 0.4 } }}
                      >
                        <MenuItem value="learner" sx={{ fontSize: '12px' }}>{t('USERS.DETAIL.LEARNER')}</MenuItem>
                        <MenuItem value="reviewer" sx={{ fontSize: '12px' }}>{t('USERS.DETAIL.REVIEWER')}</MenuItem>
                      </SearchSelect>
                      <Tooltip title={t('USERS.DETAIL.REMOVE')}>
                        <IconButton
                          size="small"
                          aria-label={t('USERS.DETAIL.REMOVE_FROM_ARIA', { name: c.name || t('USERS.DETAIL.GROUP') })}
                          onClick={() => setGroupToRemove(c)}
                          sx={{ color: '#9CA3AF', p: 0.3 }}
                        >
                          <RemoveCircleOutlineOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  </Box>
                ))
              ) : (
                <Typography sx={{ fontSize: '13px', color: '#6B7280', py: 1 }}>
                  {t('USERS.DETAIL.NO_GROUPS')}
                </Typography>
              )}

              {/* Bottom footnote */}

            </Box>
          </Card>

          {/* Card 5: Reviewers. From the group roles (Task 16a / 18): the Reviewers of each group
              where this user is a Learner. Person-to-person reviews ("Add individual user") are
              deferred Task 16, so they are not shown here. */}
          <Card
            sx={{
              borderRadius: '12px',
              border: '1px solid #E5E7EB',
              boxShadow: 'none',
              backgroundColor: '#FFFFFF',
              p: 2.5,
              mb: 2.5,
            }}
          >
            <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#111827', mb: 2 }}>
              {t('USERS.DETAIL.CARD_REVIEWERS')}
            </Typography>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8 }}>
              {groupReviewers.length > 0 ? (
                groupReviewers.map((r) => (
                  <Box key={`${r.group}-${r.id}`}>
                    <Typography
                      sx={{
                        fontSize: '13px',
                        fontWeight: 600,
                        color: 'primary.main',
                        cursor: 'pointer',
                        '&:hover': { textDecoration: 'underline' },
                      }}
                      onClick={() => router.push(`/users/${r.id}`)}
                    >
                      {r.name}
                    </Typography>
                    <Typography sx={{ fontSize: '11.5px', color: '#6B7280' }}>
                      {t('USERS.DETAIL.REVIEWER_IN_GROUP', { group: r.group })}
                    </Typography>
                  </Box>
                ))
              ) : (
                <Typography sx={{ fontSize: '13px', color: '#6B7280', py: 0.5 }}>
                  {t('USERS.DETAIL.NO_GROUP_REVIEWERS')}
                </Typography>
              )}
            </Box>
          </Card>

          {/* Card 6: Learning progress */}
          <Card
            sx={{
              borderRadius: '12px',
              border: '1px solid #E5E7EB',
              boxShadow: 'none',
              backgroundColor: '#FFFFFF',
              p: 2.5,
            }}
          >
            <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#111827', mb: 2 }}>
              {t('USERS.DETAIL.CARD_PROGRESS')}
            </Typography>

            {progressLoading && <CircularProgress size={20} sx={{ color: 'primary.main', mb: 2 }} />}
            {!progressLoading && courseProgress.length === 0 && (
              <Typography sx={{ fontSize: '13px', color: '#6B7280', mb: 2 }}>{t('USERS.DETAIL.NO_COURSES')}</Typography>
            )}
            {courseProgress.map((c) => (
              <Box key={c.courseId} sx={{ mb: 2 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, gap: 1 }}>
                  <Typography sx={{ fontSize: '13px', fontWeight: 500, color: '#374151' }}>{c.title}</Typography>
                  <Typography sx={{ fontSize: '12.5px', fontWeight: 600, color: '#6B7280' }}>{c.progress}%</Typography>
                </Box>
                <LinearProgress
                  variant="determinate"
                  value={c.progress}
                  sx={{
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: '#E5E7EB',
                    '& .MuiLinearProgress-bar': {
                      backgroundColor: 'primary.main',
                      borderRadius: 3,
                    },
                  }}
                />
              </Box>
            ))}

            {/* <MuiLink
              underline="hover"
              onClick={() => router.push('/reports')}
              sx={{
                fontSize: '12.5px',
                fontWeight: 600,
                color: 'primary.main',
                cursor: 'pointer',
              }}
            >
              View in Insights
            </MuiLink> */}
          </Card>
        </Grid>
      </Grid>

      <UserActionDialog
        open={dialogType === 'block'}
        onClose={() => setDialogType(null)}
        title={t('USERS.DETAIL.ARCHIVE_TITLE', { name: parsedUser.fullName })}
        confirmLabel={t('USERS.DETAIL.ARCHIVE_CONFIRM')}
        confirmColors={DARK_CONFIRM_COLORS}
        onConfirm={() => handleStatusChange('blocked', 'block')}
      >
        <DialogText mb={2}>
          {t('USERS.DETAIL.ARCHIVE_BODY1')}
        </DialogText>
        <DialogText mb={3}>{t('USERS.DETAIL.ARCHIVE_BODY2')}</DialogText>
      </UserActionDialog>

      <UserActionDialog
        open={dialogType === 'unblock'}
        onClose={() => setDialogType(null)}
        title={t('USERS.DETAIL.RESTORE_TITLE', { name: parsedUser.fullName })}
        confirmLabel={t('USERS.DETAIL.RESTORE_CONFIRM')}
        confirmColors={DARK_CONFIRM_COLORS}
        onConfirm={() => handleStatusChange('active', 'unblock')}
      >
        <DialogText mb={3}>
          {t('USERS.DETAIL.RESTORE_BODY')}
        </DialogText>
      </UserActionDialog>

      <UserActionDialog
        open={dialogType === 'delete'}
        onClose={() => setDialogType(null)}
        title={t('USERS.DETAIL.DELETE_TITLE', { name: parsedUser.fullName })}
        titleMb={1.5}
        confirmLabel={t('USERS.DETAIL.DELETE_CONFIRM')}
        confirmColors={DANGER_CONFIRM_COLORS}
        onConfirm={handleDeleteUser}
      >
        <DialogText mb={2}>{t('USERS.DETAIL.DELETE_BODY')}</DialogText>
        {/* Shaded gray retention box */}
        <Box
          sx={{
            backgroundColor: '#F4F4F5',
            border: '1px solid #E4E4E7',
            borderRadius: '8px',
            px: 2,
            py: 1.5,
            mb: 3,
          }}
        >
          <Typography sx={{ fontSize: '13.5px', color: '#52525B' }}>
            {t('USERS.DETAIL.RETENTION')}
          </Typography>
        </Box>
      </UserActionDialog>

      {/* Confirmation Dialog for group/review removal */}
      <Dialog
        open={confirmDialog.open}
        onClose={() => setConfirmDialog((prev) => ({ ...prev, open: false }))}
        PaperProps={{ sx: { borderRadius: '12px', p: 1, maxWidth: 420 } }}
      >
        <DialogTitle sx={{ fontWeight: 700, fontSize: '16px', color: '#111827' }}>
          {confirmDialog.title}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '13.5px', color: '#4B5563' }}>
            {confirmDialog.description}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            size="small"
            onClick={() => setConfirmDialog((prev) => ({ ...prev, open: false }))}
            sx={{ textTransform: 'none', color: '#6B7280' }}
          >
            {t('USERS.DETAIL.CANCEL')}
          </Button>
          <Button
            size="small"
            variant="contained"
            color="primary"
            onClick={() => {
              setConfirmDialog((prev) => ({ ...prev, open: false }));
              setFeedback({
                open: true,
                message: t('USERS.DETAIL.ACTION_EXECUTED_NAMED', { title: confirmDialog.title }),
                severity: 'success',
              });
            }}
            sx={{ textTransform: 'none', borderRadius: '6px' }}
          >
            {t('USERS.DETAIL.CONFIRM')}
          </Button>
        </DialogActions>
      </Dialog>

      <AddToGroupDialog
        open={addGroupOpen}
        userName={parsedUser.fullName}
        currentGroups={userGroups}
        onClose={() => setAddGroupOpen(false)}
        onAdd={handleAddToGroup}
        onRemove={handleRemoveFromGroup}
      />
      <AddAsReviewerDialog
        open={addReviewOpen}
       userName={parsedUser.fullName}
        currentGroups={userGroups}
        onClose={() => setAddReviewOpen(false)}
       onConfirm={handleAddAsReviewer}
      />
      <Dialog open={Boolean(groupToRemove)} onClose={() => setGroupToRemove(null)}>
        <DialogTitle sx={{ fontWeight: 700, fontSize: '16px' }}>{t('USERS.DETAIL.REMOVE_FROM_TITLE', { group: groupToRemove?.name })}</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '13.5px', color: '#4B5563' }}>
            {t('USERS.DETAIL.REMOVE_FROM_BODY', { name: parsedUser.fullName, group: groupToRemove?.name })}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setGroupToRemove(null)}>{t('USERS.DETAIL.CANCEL')}</Button>
          <Button
            variant="contained"
            onClick={async () => {
              const g = groupToRemove;
              setGroupToRemove(null);
              if (!g) return;
              try {
                await handleRemoveFromGroup(g);
              } catch (e) {
                setFeedback({ open: true, message: apiErrorMessage(e) || t('USERS.DETAIL.MSG_REMOVE_GROUP_FAILED'), severity: 'error' });
              }
            }}
          >
            {t('USERS.DETAIL.REMOVE')}
          </Button>
        </DialogActions>
      </Dialog>

  
      {/* Snackbar feedback */}
      <Snackbar
        open={feedback.open}
        autoHideDuration={3000}
        onClose={() => setFeedback((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => setFeedback((prev) => ({ ...prev, open: false }))}
          severity={feedback.severity}
          sx={{ width: '100%', borderRadius: '8px' }}
        >
          {feedback.message}
        </Alert>
      </Snackbar>

      {/* CreateUserModal in edit mode */}
      {isEditModalOpen && (
        <CreateUserModal
          open={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          onSuccess={() => {
            setIsEditModalOpen(false);
            fetchUserDetails();
          }}
          isEdit={true}
          initialData={toEditInitialData(userId, parsedUser)}
        />
      )}
      {/*       <SupportSignInDialog
        open={supportOpen}
        userId={userId}
        userName={parsedUser.fullName}
        onClose={() => setSupportOpen(false)}
        onStarted={() =>
          setFeedback({ open: true, message: t('SUPPORT.MSG_STARTED', { name: parsedUser.fullName }), severity: 'success' })
        }
      /> */}
      <SendNotificationDialog
        open={isNotifyOpen}
        userName={parsedUser.fullName}
        role={roleLabel}
        location={[parsedUser.state, parsedUser.district].filter((v) => v && v !== '-').join(' - ')}
        onClose={() => setIsNotifyOpen(false)}
        onSend={async (message) => {
          const adminId = typeof window !== 'undefined' ? localStorage.getItem('userId') || '' : '';
          const adminName = typeof window !== 'undefined'
            ? [localStorage.getItem('firstName'), localStorage.getItem('lastName')].filter(Boolean).join(' ') || localStorage.getItem('name') || ''
            : '';
          await sendInAppNotification({
            userId: userId as string,
            title: t('USERS.DETAIL.NOTIFY_DEFAULT_TITLE'),
            message,
            sender: { id: adminId, name: adminName },
          });
          setIsNotifyOpen(false);
          setFeedback({ open: true, message: t('USERS.DETAIL.NOTIFY_SENT', { name: parsedUser.fullName }), severity: 'success' });
        }}
      />
    </Box>
  );
}

export const getServerSideProps = async ({ locale }: { locale: string }) => {
  return {
    props: {
      ...(await serverSideTranslations(locale || 'en', ['common'], nextI18NextConfig as any)),
    },
  };
};
