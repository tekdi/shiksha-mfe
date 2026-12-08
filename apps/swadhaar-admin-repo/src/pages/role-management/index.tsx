import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Snackbar } from '@mui/material';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../next-i18next.config.js';
import PageHeader from '@/components/common/PageHeader';
import CommonButton from '@/components/common/CommonButton';
import SwadhaarDataTable, { ColumnDef } from '@/components/common/SwadhaarDataTable';
import RoleFormDialog, { RoleSaved } from '@/components/masters/RoleFormDialog';
import {
  MasterRowActions,
  MasterStatusChip,
  MastersFilterBar,
  StatusChangeDialog,
} from '@/components/masters/MastersShared';
import { useDebounced, useMasterList } from '@/components/masters/useMasterList';
import { listRoles, Role, updateRole } from '@/services/MastersService';
import { apiErrorMessage } from '@/utils/concurrency';
import { StatusFilter } from '@/utils/masters';

interface Feedback {
  open: boolean;
  message: string;
  severity: 'success' | 'error';
}

/**
 * Role Management (Administration menu): list, add, rename, deactivate and reactivate organisation roles.
 * A new role gets the Trainer role's permissions. Admin, Learner and Reviewer are fixed and not listed.
 * Nothing is deleted; users keep a deactivated role.
 */
export default function RoleManagementPage() {
  const { t } = useTranslation();
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const [status, setStatus] = useState<StatusFilter>('all');
  const filters = useMemo(() => ({ search, status }), [search, status]);
  const list = useMasterList(listRoles, filters);
  const { setPage } = list;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Role | null>(null);
  // The target stays set while the dialog closes, so its text doesn't change mid-animation
  const [statusTarget, setStatusTarget] = useState<Role | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ open: false, message: '', severity: 'success' });

  useEffect(() => setPage(0), [search, status, setPage]);

  const notify = (message: string, severity: Feedback['severity'] = 'success') =>
    setFeedback({ open: true, message, severity });

  const openForm = (role: Role | null) => {
    setEditing(role);
    setFormOpen(true);
  };

  const handleSaved = ({ role, mode }: RoleSaved) => {
    setFormOpen(false);
    notify(
      mode === 'create'
        ? t('ADMINISTRATION.ROLE.CREATED', { name: role.name })
        : t('ADMINISTRATION.ROLE.UPDATED', { name: role.name })
    );
    list.reload();
  };

  const handleStatusChange = async () => {
    if (!statusTarget) return;
    const target = statusTarget;
    setStatusSaving(true);
    try {
      await updateRole(target.roleId, { isActive: !target.isActive });
      notify(
        t(target.isActive ? 'ADMINISTRATION.ROLE.DEACTIVATED' : 'ADMINISTRATION.ROLE.REACTIVATED', {
          name: target.name,
        })
      );
      list.reload();
    } catch (err) {
      notify(apiErrorMessage(err) || t('ADMINISTRATION.ERRORS.SAVE_FAILED'), 'error');
    } finally {
      setStatusSaving(false);
      setStatusOpen(false);
    }
  };

  const askStatusChange = (role: Role) => {
    setStatusTarget(role);
    setStatusOpen(true);
  };

  const columns: ColumnDef<Role>[] = useMemo(
    () => [
      { id: 'name', label: t('ADMINISTRATION.ROLE.NAME'), minWidth: 220 },
      { id: 'code', label: t('ADMINISTRATION.ROLE.CODE'), minWidth: 160 },
      {
        id: 'userCount',
        label: t('ADMINISTRATION.COLUMNS.USERS'),
        align: 'right',
        render: (row) => String(row.userCount ?? 0),
      },
      {
        id: 'isActive',
        label: t('COMMON.STATUS'),
        render: (row) => <MasterStatusChip isActive={row.isActive} />,
      },
      {
        id: 'actions',
        label: t('COMMON.ACTIONS'),
        align: 'center',
        render: (row) => (
          <MasterRowActions
            isActive={row.isActive}
            onEdit={() => openForm(row)}
            onToggleActive={() => askStatusChange(row)}
          />
        ),
      },
    ],
    [t]
  );

  return (
    <Box sx={{ py: 1 }}>
      <PageHeader
        title={t('ADMINISTRATION.ROLE.TITLE')}
        subtitle={t('ADMINISTRATION.ROLE.SUBTITLE')}
        actions={
          <CommonButton variant="primary" startIcon={<BadgeOutlinedIcon />} onClick={() => openForm(null)}>
            {t('ADMINISTRATION.ROLE.ADD')}
          </CommonButton>
        }
      />

      <MastersFilterBar
        search={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder={t('ADMINISTRATION.ROLE.SEARCH_PLACEHOLDER')}
        status={status}
        onStatusChange={setStatus}
        onClear={() => {
          setSearchInput('');
          setStatus('all');
        }}
      />

      <SwadhaarDataTable<Role>
        columns={columns}
        data={list.rows}
        keyExtractor={(row) => row.roleId}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        hideToolbar
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        totalCount={list.totalCount}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        emptyMessage={t('ADMINISTRATION.ROLE.EMPTY')}
      />

      <RoleFormDialog
        open={formOpen}
        role={editing}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
      />

      <StatusChangeDialog
        open={statusOpen}
        group="ROLE"
        deactivate={Boolean(statusTarget?.isActive)}
        name={statusTarget?.name ?? ''}
        userCount={statusTarget?.userCount ?? 0}
        loading={statusSaving}
        onConfirm={handleStatusChange}
        onClose={() => setStatusOpen(false)}
      />

      <Snackbar
        open={feedback.open}
        autoHideDuration={4000}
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
    </Box>
  );
}

export const getStaticProps = async ({ locale }: { locale: string }) => ({
  props: {
    ...(await serverSideTranslations(locale || 'en', ['common'], nextI18NextConfig as any, ['en', 'mr', 'hi'])),
  },
});
