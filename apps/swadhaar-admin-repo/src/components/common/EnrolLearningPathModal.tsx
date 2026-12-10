import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Box,
  Typography,
  Tabs,
  Tab,
  InputAdornment,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Checkbox,
  CircularProgress,
  Chip,
  Alert,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import { useTranslation } from 'next-i18next';
import { getCohortSearch, getCohortLearnerIds, getCurrentMemberCount } from '@/services/CohortService';
import { getTenantRoles, listUsersByRoles, roleLabelFor } from '@/services/UserService';
import {
  assignPathwayToUser,
  addPathwayUsers,
  enrolLearnerInCourses,
  getPathwayCourseIds,
  withLanguageVersions,
  addPathwayCohorts,
  getPathwayEnrolled,
  removePathFromCohort,
  removePathFromUser,
} from '@/services/PathwayService';
import CommonDialog from './CommonDialog';
import { BRAND, NEUTRAL } from '@/styles/customTheme';
import CommonButton from './CommonButton';
import { apiErrorMessage, runWithConcurrency } from '@/utils/concurrency';
import CommonTextField from './CommonTextField';

type EnrolTab = 'groups' | 'users';

interface EnrolLearningPathModalProps {
  open: boolean;
  onClose: () => void;
  learningPathTitle?: string;
  /** Learning path the selected users or groups are enrolled in */
  pathwayId?: string;
  /** Course ids of the path's steps, used to enrol groups; read from the pathway when not given */
  courseIds?: string[];
  onEnrolSuccess?: (count: number, type: EnrolTab) => void;
   /** Called after a group or user is removed from the path, so the page can refresh its enrolled counts */
  onRemoved?: (type: EnrolTab) => void;
}

interface GroupRow {
  id: string;
  name: string;
  members: string;
  alreadyEnrolled: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  alreadyEnrolled: string;
}

const NOT_ENROLLED = '—';
const ENROLLED_MARKER = 'Enrolled';
const N_USERS_MARKER = '[N] users';

const FALLBACK_GROUPS: GroupRow[] = [];
const FALLBACK_USERS: UserRow[] = [];

const HEADER_CELL_SX = {
  backgroundColor: NEUTRAL.canvas,
  fontWeight: 600,
  fontSize: '12px',
  color: NEUTRAL.muted,
} as const;
const CHECKBOX_SX = { color: 'primary.main', '&.Mui-checked': { color: 'primary.main' } } as const;
const MUTED_CELL_SX = { fontSize: '13px', color: NEUTRAL.muted } as const;
const EMPTY_CELL_SX = { py: 3, color: NEUTRAL.muted } as const;

/** Returns the i18n key suffix for "group(s)/user(s)" wording. */
const getCountSuffix = (tab: EnrolTab, count: number): string => {
  const singular = count === 1;
  if (tab === 'groups') return singular ? 'GROUP' : 'GROUPS';
  return singular ? 'USER' : 'USERS';
};

const ENROL_CONCURRENCY = 5;

/**
 * The enrolment API is per learner: each learner of the selected groups is enrolled in the path's courses
 * with POST /lms-service/v1/enrollments { learnerId, courseId: [ids] }.
 */
const enrolGroups = async (pathwayId: string, groupIds: string[], courseIds?: string[]): Promise<void> => {
  // The path's courses with their Hindi and Marathi versions, so learners get the course in every language
  const courses = await withLanguageVersions(courseIds?.length ? courseIds : await getPathwayCourseIds(pathwayId));
  if (courses.length === 0) {
    throw new Error('This learning path has no courses yet. Add courses before enrolling groups.');
  }
  const groupLearners = await Promise.all(groupIds.map((cohortId) => getCohortLearnerIds(cohortId)));
  const learnerIds = Array.from(new Set(groupLearners.flat()));
  if (learnerIds.length === 0) {
    throw new Error('The selected groups have no learners to enrol.');
  }
  let failed = 0;
  let firstError = '';
  await runWithConcurrency(learnerIds, ENROL_CONCURRENCY, (learnerId) =>
    enrolLearnerInCourses(learnerId, courses).then(
      () => undefined,
      (err: any) => {
        failed += 1;
        firstError = firstError || apiErrorMessage(err);
      }
    )
  );
  if (failed > 0) {
    const reason = firstError ? `: ${firstError}` : '';
    throw new Error(`${failed} of ${learnerIds.length} learner(s) could not be enrolled${reason}`);
  }
  // Remember the groups so the learning path list can show them in the Enrolled column
  await addPathwayCohorts(courses, groupIds).catch((err) => console.error('Could not record enrolled groups:', err));
};

/**
 * Individual users: the path is assigned to each user (POST /user/v1/pathway/assign) and each user is enrolled in the
 * path's courses (POST /lms-service/v1/enrollments). The learner app lists only LMS enrollments, so without the
 * enrollment the courses never show for the user. Courses a user is already enrolled in are skipped by the LMS.
 */
const enrolUsers = async (pathwayId: string, userIds: string[], courseIds?: string[]): Promise<void> => {
   // The path's courses with their Hindi and Marathi versions, so learners get the course in every language
  const courses = await withLanguageVersions(courseIds?.length ? courseIds : await getPathwayCourseIds(pathwayId));
  if (courses.length === 0) {
    throw new Error('This learning path has no courses yet. Add courses before enrolling users.');
  }
  let failed = 0;
  let firstError = '';
  await runWithConcurrency(userIds, ENROL_CONCURRENCY, (userId) =>
    Promise.all([assignPathwayToUser(userId, pathwayId), enrolLearnerInCourses(userId, courses)]).then(
      () => undefined,
      (err: any) => {
        failed += 1;
        firstError = firstError || apiErrorMessage(err);
      }
    )
  );
  // Remember the users so the builder and the learning path list can show them again
  await addPathwayUsers(courses, userIds).catch((err) => console.error('Could not record enrolled users:', err));
  if (failed > 0) {
    const reason = firstError ? `: ${firstError}` : '';
    throw new Error(`${failed} of ${userIds.length} user(s) could not be enrolled${reason}`);
  }
};
export const EnrolLearningPathModal: React.FC<EnrolLearningPathModalProps> = ({
  open,
  onClose,
  learningPathTitle,
  pathwayId,
  courseIds,
  onEnrolSuccess,
  onRemoved,
}) => {
  const { t } = useTranslation();
  const pathTitle = learningPathTitle ?? t('ENROL_LEARNING_PATH.DEFAULT_TITLE');
  const [activeTab, setActiveTab] = useState<EnrolTab>('groups');

  // Groups state
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);

  // Users state
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  // Groups and users already enrolled in this path (shown checked and disabled)
  const [enrolledGroupIds, setEnrolledGroupIds] = useState<string[]>([]);
  const [enrolledUserIds, setEnrolledUserIds] = useState<string[]>([]);

  // Feedback state
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);

  // An enrolled group or user the admin is removing from the path (confirmed in a dialog first)
  const [toRemove, setToRemove] = useState<{ type: EnrolTab; id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const handleConfirmRemove = async () => {
    if (!toRemove || !pathwayId) return;
    const { type, id, name } = toRemove;
    setRemoving(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      if (type === 'groups') {
        const count = await removePathFromCohort(pathwayId, id);
        setEnrolledGroupIds((prev) => prev.filter((g) => g !== id));
        setFeedbackMessage(t('ENROL_LEARNING_PATH.REMOVED_GROUP', { name, count }));
      } else {
        const withdrawn = await removePathFromUser(pathwayId, id);
        setEnrolledUserIds((prev) => prev.filter((u) => u !== id));
        setFeedbackMessage(
          t(withdrawn ? 'ENROL_LEARNING_PATH.REMOVED_USER' : 'ENROL_LEARNING_PATH.KEPT_THROUGH_GROUP', { name })
        );
      }
      onRemoved?.(type);
      setToRemove(null);
    } catch (err) {
      setErrorMessage(apiErrorMessage(err) || t('ENROL_LEARNING_PATH.REMOVE_FAILED'));
      setToRemove(null);
    } finally {
      setRemoving(false);
    }
  };

  /** "Enrolled" plus a Remove link, for a group or user already in the path */
  const renderEnrolledCell = (type: EnrolTab, id: string, name: string) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <span>{t('ENROL_LEARNING_PATH.ENROLLED')}</span>
      <CommonButton
        variant="text"
        size="small"
        disabled={removing || enrolling}
        onClick={(e) => {
          e.stopPropagation();
          setToRemove({ type, id, name });
        }}
        sx={{ minWidth: 0, px: 0.75, py: 0, fontSize: '12px', color: '#DC2626' }}
      >
        {t('ENROL_LEARNING_PATH.REMOVE')}
      </CommonButton>
    </Box>
  );
  // Fetch Groups from CohortService
  const fetchGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const payload = {
        limit: 50,
        offset: 0,
        sort: ['updatedAt', 'desc'],
        filters: {
          status: ['active', 'draft'],
        },
      };

      const response = await getCohortSearch(payload);
      const rawList = response?.result?.results?.cohortDetails || [];

      // If API returns groups, map them
      if (rawList.length > 0) {
        const counts = await Promise.all(rawList.map((g: any) => getCurrentMemberCount(g.cohortId)));
        const enriched: GroupRow[] = rawList.map((g: any, idx: number) => ({
          id: g.cohortId || `group-${idx}`,
          name: g.name || `Group ${idx + 1}`,
          members: String(counts[idx] ?? g.youthCount ?? 0),
          alreadyEnrolled: NOT_ENROLLED,
        }));
        setGroups(enriched);
      } else {
        setGroups([]);
      }
    } catch (err) {
      console.warn('Could not fetch live groups:', err);
      setGroups([]);
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  // Fetch Users from UserService
  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      // /user/v1/list returns only Students (404 when there are none) unless a role is sent,
      // so the learners to enrol are listed per organisation role of the tenant (Task 8b: role type, not the title)
      const roles = await getTenantRoles(['organisation']);
      const learnerRoles = roles.map((r) => r.name);
      const { users: rawUsers } = await listUsersByRoles({ limit: 50, offset: 0, filters: {} }, learnerRoles);

      if (rawUsers.length > 0) {
        const mapped: UserRow[] = rawUsers.map((u: any, idx: number) => {
          const fn = u.firstName || '';
          const ln = u.lastName || '';
          const name =
            u.name ||
            [fn, ln].filter(Boolean).join(' ') ||
            u.username ||
            t('ENROL_LEARNING_PATH.USER_FALLBACK_NAME', { index: idx + 1 });
          const role = roleLabelFor(roles, u.role || u.tenantData?.[0]?.roleName) || '-';
          return {
            id: u.userId || u.id || `user-${idx}`,
            name,
            email: u.email && u.email !== '-' ? u.email : u.username || NOT_ENROLLED,
            role,
            alreadyEnrolled: NOT_ENROLLED,
          };
        });
        setUsers(mapped);
      } else {
        setUsers([]);
      }
    } catch (err) {
      console.warn('Could not fetch live users, using fallback:', err);
      setUsers(FALLBACK_USERS);
    } finally {
      setLoadingUsers(false);
    }
  }, [t]);

  useEffect(() => {
    if (open) {
      fetchGroups();
      fetchUsers();
      setSelectedGroupIds([]);
      setSelectedUserIds([]);
      setEnrolledGroupIds([]);
      setEnrolledUserIds([]);
      if (pathwayId) {
        getPathwayEnrolled(pathwayId)
          .then(({ groupIds, userIds }) => {
            setEnrolledGroupIds(groupIds);
            setEnrolledUserIds(userIds);
          })
          .catch((err) => console.warn('Could not load enrolled groups and users:', err));
      }
      setFeedbackMessage(null);
      setErrorMessage(null);
    }
  }, [open, pathwayId, fetchGroups, fetchUsers]);

  // Filtered lists
  const filteredGroups = useMemo(() => {
    if (!groupSearch.trim()) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(groupSearch.toLowerCase()));
  }, [groups, groupSearch]);

  const filteredUsers = useMemo(() => {
    if (!userSearch.trim()) return users;
    const q = userSearch.toLowerCase();
    return users.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users, userSearch]);

  const selectableGroups = useMemo(
    () => filteredGroups.filter((g) => !enrolledGroupIds.includes(g.id)),
    [filteredGroups, enrolledGroupIds]
  );
  const selectableUsers = useMemo(
    () => filteredUsers.filter((u) => !enrolledUserIds.includes(u.id)),
    [filteredUsers, enrolledUserIds]
  );

  // Selection handlers
  const handleToggleGroup = (id: string) => {
    if (enrolledGroupIds.includes(id)) return;
    setSelectedGroupIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllGroups = () => {
    if (selectedGroupIds.length === selectableGroups.length) {
      setSelectedGroupIds([]);
    } else {
      setSelectedGroupIds(selectableGroups.map((g) => g.id));
    }
  };

  const handleToggleUser = (id: string) => {
    if (enrolledUserIds.includes(id)) return;
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllUsers = () => {
    if (selectedUserIds.length === selectableUsers.length) {
      setSelectedUserIds([]);
    } else {
      setSelectedUserIds(selectableUsers.map((u) => u.id));
    }
  };

  const isGroupsTab = activeTab === 'groups';
  const currentSelectionCount = isGroupsTab ? selectedGroupIds.length : selectedUserIds.length;
  const enrolledInList = isGroupsTab
    ? groups.filter((g) => enrolledGroupIds.includes(g.id)).length
    : users.filter((u) => enrolledUserIds.includes(u.id)).length;
  const displayedSelectedCount = currentSelectionCount + enrolledInList;
  const currentTotalFound = isGroupsTab ? filteredGroups.length : filteredUsers.length;
  const currentSearch = isGroupsTab ? groupSearch : userSearch;

  const formatEnrolled = (value: string) => {
    if (!value || value === NOT_ENROLLED) return NOT_ENROLLED;
    if (value === ENROLLED_MARKER) return t('ENROL_LEARNING_PATH.ENROLLED');
    if (value === N_USERS_MARKER) return t('ENROL_LEARNING_PATH.N_USERS');
    return value;
  };

  const handleSearchChange = (value: string) => {
    if (isGroupsTab) setGroupSearch(value);
    else setUserSearch(value);
  };

  const handleEnrol = async () => {
    const count = currentSelectionCount;
    setErrorMessage(null);
    if (!pathwayId) {
      setErrorMessage('Save the learning path before enrolling users or groups.');
      return;
    }
    setEnrolling(true);
    try {
      if (isGroupsTab) {
        await enrolGroups(pathwayId, selectedGroupIds, courseIds);
      } else {
         await enrolUsers(pathwayId, selectedUserIds, courseIds);
      }
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.params?.errmsg || err?.response?.data?.message || err?.message || 'Enrolment failed.');
      setEnrolling(false);
      return;
    }
    setEnrolling(false);
    setFeedbackMessage(
      t(`ENROL_LEARNING_PATH.SUCCESS_${getCountSuffix(activeTab, count)}`, { count, title: pathTitle })
    );
    if (onEnrolSuccess) {
      onEnrolSuccess(count, activeTab);
    }
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  const renderLoader = () => (
    <Box sx={{ p: 4, display: 'flex', justifyContent: 'center' }}>
      <CircularProgress size={28} sx={{ color: 'primary.main' }} />
    </Box>
  );

  const renderGroupsTable = () => (
    <Table size="small" stickyHeader>
      <TableHead>
        <TableRow sx={{ backgroundColor: NEUTRAL.canvas }}>
          <TableCell padding="checkbox" sx={{ backgroundColor: NEUTRAL.canvas }}>
            <Checkbox
              size="small"
              disabled={selectableGroups.length === 0}
              checked={selectableGroups.length > 0 && selectedGroupIds.length === selectableGroups.length}
              indeterminate={selectedGroupIds.length > 0 && selectedGroupIds.length < selectableGroups.length}
              onChange={handleSelectAllGroups}
              sx={CHECKBOX_SX}
            />
          </TableCell>
          <TableCell sx={HEADER_CELL_SX}>{t('ENROL_LEARNING_PATH.COLUMNS.GROUP')}</TableCell>
          <TableCell sx={HEADER_CELL_SX}>{t('ENROL_LEARNING_PATH.COLUMNS.MEMBERS')}</TableCell>
          <TableCell sx={HEADER_CELL_SX}>{t('ENROL_LEARNING_PATH.COLUMNS.ALREADY_ENROLLED')}</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {filteredGroups.map((g) => {
          const isEnrolled = enrolledGroupIds.includes(g.id);
          const isSelected = isEnrolled || selectedGroupIds.includes(g.id);
          return (
            <TableRow
              key={g.id}
              hover={!isEnrolled}
              onClick={() => handleToggleGroup(g.id)}
              sx={{
                cursor: isEnrolled ? 'default' : 'pointer',
                backgroundColor: isSelected ? BRAND.primarySoft : 'inherit',
                opacity: isEnrolled ? 0.7 : 1,
              }}
            >
              <TableCell padding="checkbox">
                <Checkbox size="small" checked={isSelected} disabled={isEnrolled} sx={CHECKBOX_SX} />
              </TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: '13px', color: NEUTRAL.ink }}>{g.name}</TableCell>
              <TableCell sx={MUTED_CELL_SX}>{g.members}</TableCell>
               <TableCell sx={MUTED_CELL_SX}>
                {isEnrolled ? renderEnrolledCell('groups', g.id, g.name) : formatEnrolled(g.alreadyEnrolled)}
              </TableCell>
            </TableRow>
          );
        })}
        {filteredGroups.length === 0 && (
          <TableRow>
            <TableCell colSpan={4} align="center" sx={EMPTY_CELL_SX}>
              {t('ENROL_LEARNING_PATH.NO_GROUPS')}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );

  const renderUsersTable = () => (
    <Table size="small" stickyHeader>
      <TableHead>
        <TableRow sx={{ backgroundColor: NEUTRAL.canvas }}>
          <TableCell padding="checkbox" sx={{ backgroundColor: NEUTRAL.canvas }}>
            <Checkbox
              size="small"
              disabled={selectableUsers.length === 0}
              checked={selectableUsers.length > 0 && selectedUserIds.length === selectableUsers.length}
              indeterminate={selectedUserIds.length > 0 && selectedUserIds.length < selectableUsers.length}
              onChange={handleSelectAllUsers}
              sx={CHECKBOX_SX}
            />
          </TableCell>
          <TableCell sx={HEADER_CELL_SX}>{t('ENROL_LEARNING_PATH.COLUMNS.USER')}</TableCell>
          <TableCell sx={HEADER_CELL_SX}>{t('ENROL_LEARNING_PATH.COLUMNS.ROLE')}</TableCell>
          <TableCell sx={HEADER_CELL_SX}>{t('ENROL_LEARNING_PATH.COLUMNS.ALREADY_ENROLLED')}</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {filteredUsers.map((u) => {
          const isEnrolled = enrolledUserIds.includes(u.id);
          const isSelected = isEnrolled || selectedUserIds.includes(u.id);
          return (
            <TableRow
              key={u.id}
              hover={!isEnrolled}
              onClick={() => handleToggleUser(u.id)}
              sx={{
                cursor: isEnrolled ? 'default' : 'pointer',
                backgroundColor: isSelected ? BRAND.primarySoft : 'inherit',
                opacity: isEnrolled ? 0.7 : 1,
              }}
            >
              <TableCell padding="checkbox">
                <Checkbox size="small" checked={isSelected} disabled={isEnrolled} sx={CHECKBOX_SX} />
              </TableCell>
              <TableCell>
                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '13px', color: NEUTRAL.ink }}>{u.name}</Typography>
                  <Typography variant="caption" sx={{ color: NEUTRAL.muted, fontSize: '11px' }}>
                    {u.email}
                  </Typography>
                </Box>
              </TableCell>
              <TableCell>
                <Chip
                  label={u.role}
                  size="small"
                  sx={{
                    fontSize: '11px',
                    fontWeight: 500,
                    height: 20,
                    backgroundColor: '#F3F4F6',
                    color: '#374151',
                  }}
                />
              </TableCell>
              <TableCell sx={MUTED_CELL_SX}>
                {isEnrolled ? renderEnrolledCell('users', u.id, u.name) : formatEnrolled(u.alreadyEnrolled)}
              </TableCell>
            </TableRow>
          );
        })}
        {filteredUsers.length === 0 && (
          <TableRow>
            <TableCell colSpan={4} align="center" sx={EMPTY_CELL_SX}>
              {t('ENROL_LEARNING_PATH.NO_USERS')}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );

  const renderTableContent = () => {
    if (isGroupsTab) return loadingGroups ? renderLoader() : renderGroupsTable();
    return loadingUsers ? renderLoader() : renderUsersTable();
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      {/* Dialog Header */}
      <DialogTitle
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          pb: 1.5,
          pt: 2.5,
          px: 3,
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2 }}>
            <Typography variant="h6" sx={{ fontWeight: 700, color: NEUTRAL.ink, fontSize: '19px' }}>
              {t('ENROL_LEARNING_PATH.TITLE', { title: pathTitle })}
            </Typography>
          </Box>
          <Typography variant="body2" sx={{ color: NEUTRAL.muted, fontSize: '13px' }}>
            {t('ENROL_LEARNING_PATH.SUBTITLE')}
          </Typography>
        </Box>

        <IconButton size="small" onClick={onClose} aria-label={t('COMMON.CLOSE')} sx={{ color: '#3D3B37' }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      {/* Tabs Row */}
      <Box sx={{ px: 3, borderBottom: `1px solid ${NEUTRAL.divider}` }}>
        <Tabs
          value={activeTab}
          onChange={(_, val) => setActiveTab(val)}
          sx={{
            minHeight: 40,
            '& .MuiTabs-indicator': {
              backgroundColor: 'primary.main',
              height: 2,
            },
            '& .MuiTab-root': {
              minHeight: 40,
              textTransform: 'none',
              fontWeight: 500,
              fontSize: '14px',
              color: NEUTRAL.muted,
              px: 2,
              '&.Mui-selected': {
                color: 'primary.main',
                fontWeight: 600,
              },
            },
          }}
        >
          <Tab value="groups" label={t('ENROL_LEARNING_PATH.TAB_GROUPS')} />
          <Tab value="users" label={t('ENROL_LEARNING_PATH.TAB_USERS')} />
        </Tabs>
      </Box>

      {/* Dialog Body */}
      <DialogContent sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {feedbackMessage && (
          <Alert severity="success" sx={{ mb: 1 }}>
            {feedbackMessage}
          </Alert>
        )}
        {errorMessage && (
          <Alert severity="error" sx={{ mb: 1 }} onClose={() => setErrorMessage(null)}>
            {errorMessage}
          </Alert>
        )}

        {/* Search Input */}
        <CommonTextField
          placeholder={
            isGroupsTab ? t('ENROL_LEARNING_PATH.SEARCH_GROUPS') : t('ENROL_LEARNING_PATH.SEARCH_USERS')
          }
          value={currentSearch}
          onChange={(e) => handleSearchChange(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ color: NEUTRAL.subtle, fontSize: 18 }} />
              </InputAdornment>
            ),
            endAdornment: currentSearch ? (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  aria-label={t('COMMON.CLEAR')}
                  onClick={() => handleSearchChange('')}
                >
                  <ClearIcon fontSize="small" sx={{ fontSize: 16 }} />
                </IconButton>
              </InputAdornment>
            ) : null,
          }}
        />

        {/* Counter Info */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', color: NEUTRAL.muted }}>
          <Typography variant="body2" sx={{ color: NEUTRAL.muted, fontSize: '13px' }}>
            {t('ENROL_LEARNING_PATH.FOUND', { count: currentTotalFound })} ·{' '}
            <strong style={{ color: NEUTRAL.ink }}>
              {t('ENROL_LEARNING_PATH.SELECTED', { count: displayedSelectedCount })}
            </strong>
          </Typography>
        </Box>

        {/* Table Container */}
        <TableContainer
          sx={{
            border: `1px solid ${NEUTRAL.border}`,
            borderRadius: '8px',
            maxHeight: 340,
            overflowY: 'auto',
          }}
        >
          {renderTableContent()}
        </TableContainer>

        {/* Footer Hint */}
        <Typography variant="caption" sx={{ color: NEUTRAL.muted, fontSize: '12px' }}>
          {t('ENROL_LEARNING_PATH.DATES_HINT')}
        </Typography>
      </DialogContent>

      {/* Dialog Actions */}
      <DialogActions
        sx={{
          px: 3,
          py: 2,
          borderTop: `1px solid ${NEUTRAL.divider}`,
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 1.2,
        }}
      >
        <CommonButton variant="outlined" onClick={onClose}>
          {t('COMMON.CANCEL')}
        </CommonButton>

        <CommonButton variant="primary" onClick={handleEnrol} disabled={currentSelectionCount === 0 || enrolling}>
          {t(`ENROL_LEARNING_PATH.ENROL_${getCountSuffix(activeTab, currentSelectionCount)}`, {
            count: currentSelectionCount,
          })}
        </CommonButton>
      </DialogActions>

      <CommonDialog
        open={Boolean(toRemove)}
        onClose={() => !removing && setToRemove(null)}
        title={t(
          toRemove?.type === 'groups' ? 'ENROL_LEARNING_PATH.REMOVE_GROUP_TITLE' : 'ENROL_LEARNING_PATH.REMOVE_USER_TITLE',
          { name: toRemove?.name }
        )}
        confirmLabel={removing ? t('ENROL_LEARNING_PATH.REMOVING') : t('ENROL_LEARNING_PATH.REMOVE')}
        confirmVariant="danger"
        confirmDisabled={removing}
        loading={removing}
        onConfirm={handleConfirmRemove}
      >
        <Typography sx={{ fontSize: '13.5px', color: NEUTRAL.muted }}>
          {t(
            toRemove?.type === 'groups' ? 'ENROL_LEARNING_PATH.REMOVE_GROUP_BODY' : 'ENROL_LEARNING_PATH.REMOVE_USER_BODY'
          )}
        </Typography>
      </CommonDialog>
    </Dialog>
  );
};

export default EnrolLearningPathModal;
