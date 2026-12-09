import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, Snackbar, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../next-i18next.config.js';
import PageHeader from '@/components/common/PageHeader';
import CommonDialog from '@/components/common/CommonDialog';
import CommonSelect from '@/components/common/CommonSelect';
import SwadhaarDataTable, { ColumnDef } from '@/components/common/SwadhaarDataTable';
import {
  endSupportSession,
  getSupportSessionActions,
  listSupportSessions,
  SupportAction,
  SupportSession,
  SupportStatus,
} from '@/services/SupportService';
import { apiErrorMessage } from '@/utils/concurrency';

interface Feedback {
  open: boolean;
  message: string;
  severity: 'success' | 'error';
}

const STATUS_OPTIONS: Array<SupportStatus | 'all'> = ['all', 'open', 'pending', 'ended', 'expired'];
const STATUS_COLORS: Record<SupportStatus, { backgroundColor: string; color: string }> = {
  open: { backgroundColor: '#ECFDF5', color: '#047857' },
  pending: { backgroundColor: '#FEF3C7', color: '#B45309' },
  ended: { backgroundColor: '#F3F4F6', color: '#4B5563' },
  expired: { backgroundColor: '#F3F4F6', color: '#4B5563' },
};

const when = (value?: string | null): string => (value ? new Date(value).toLocaleString() : '-');

/**
 * Support Sessions (Administration menu): every "sign in as user" session with who, whom, why and when, the number of
 * requests and refused writes, and a way to end a live session. Admin role only; the server also needs support.access.
 */
export default function SupportSessionsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<SupportStatus | 'all'>('all');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [rows, setRows] = useState<SupportSession[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>({ open: false, message: '', severity: 'success' });
  const [endTarget, setEndTarget] = useState<SupportSession | null>(null);
  const [ending, setEnding] = useState(false);
  const [viewTarget, setViewTarget] = useState<SupportSession | null>(null);
  const [actions, setActions] = useState<SupportAction[] | null>(null);

  const notify = (message: string, severity: Feedback['severity'] = 'success') =>
    setFeedback({ open: true, message, severity });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listSupportSessions({ status, page, rowsPerPage });
      setRows(result?.items ?? []);
      setTotalCount(result?.totalCount ?? 0);
    } catch (err) {
      setRows([]);
      setTotalCount(0);
      setError(apiErrorMessage(err) || t('SUPPORT.ERRORS.LOAD_FAILED'));
    } finally {
      setLoading(false);
    }
  }, [status, page, rowsPerPage, t]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!viewTarget) return;
    setActions(null);
    getSupportSessionActions(viewTarget.sessionId)
      .then(setActions)
      .catch(() => setActions([]));
  }, [viewTarget]);

  const handleEnd = async () => {
    if (!endTarget) return;
    setEnding(true);
    try {
      await endSupportSession(endTarget.sessionId);
      notify(t('SUPPORT.MSG_ENDED', { name: endTarget.targetName || endTarget.targetUsername || '' }));
      load();
    } catch (err) {
      notify(apiErrorMessage(err) || t('SUPPORT.ERRORS.END_FAILED'), 'error');
    } finally {
      setEnding(false);
      setEndTarget(null);
    }
  };

  const columns: ColumnDef<SupportSession>[] = useMemo(
    () => [
      {
        id: 'status',
        label: t('COMMON.STATUS'),
        render: (row) => (
          <Chip
            size="small"
            label={t(`SUPPORT.STATUS.${row.status.toUpperCase()}`)}
            sx={{ fontWeight: 600, ...STATUS_COLORS[row.status] }}
          />
        ),
      },
      { id: 'adminName', label: t('SUPPORT.COLUMNS.ADMIN'), minWidth: 140, render: (row) => row.adminName || '-' },
      {
        id: 'targetName',
        label: t('SUPPORT.COLUMNS.USER'),
        minWidth: 160,
        render: (row) => (
          <Box>
            <Typography sx={{ fontSize: '14px' }}>{row.targetName || '-'}</Typography>
            <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{row.targetUsername || ''}</Typography>
          </Box>
        ),
      },
      { id: 'ticketRef', label: t('SUPPORT.COLUMNS.TICKET'), minWidth: 110 },
      { id: 'reason', label: t('SUPPORT.COLUMNS.REASON'), minWidth: 220 },
      { id: 'createdAt', label: t('SUPPORT.COLUMNS.STARTED'), minWidth: 160, render: (row) => when(row.createdAt) },
      {
        id: 'expiresAt',
        label: t('SUPPORT.COLUMNS.UNTIL'),
        minWidth: 160,
        render: (row) => when(row.endedAt || row.expiresAt),
      },
      {
        id: 'requests',
        label: t('SUPPORT.COLUMNS.REQUESTS'),
        align: 'right',
        render: (row) => `${row.requests} / ${row.writesBlocked}`,
      },
      {
        id: 'actions',
        label: t('COMMON.ACTIONS'),
        align: 'center',
        minWidth: 170,
        render: (row) => (
          <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center' }}>
            <Button size="small" onClick={() => setViewTarget(row)} sx={{ textTransform: 'none' }}>
              {t('SUPPORT.VIEW_REQUESTS')}
            </Button>
            {(row.status === 'open' || row.status === 'pending') && (
              <Button size="small" color="error" onClick={() => setEndTarget(row)} sx={{ textTransform: 'none' }}>
                {t('SUPPORT.END_SESSION')}
              </Button>
            )}
          </Box>
        ),
      },
    ],
    [t]
  );

  return (
    <Box sx={{ py: 1 }}>
      <PageHeader title={t('SUPPORT.TITLE')} subtitle={t('SUPPORT.SUBTITLE')} />

      <Box sx={{ mb: 2, p: 2, backgroundColor: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: '8px', maxWidth: 280 }}>
        <Typography variant="caption" sx={{ fontWeight: 600, color: '#374151', mb: 0.6, display: 'block' }}>
          {t('COMMON.STATUS')}
        </Typography>
        <CommonSelect
          value={status}
          onChange={(value: string) => {
            setStatus(value as SupportStatus | 'all');
            setPage(0);
          }}
          options={STATUS_OPTIONS.map((value) => ({
            value,
            label: value === 'all' ? t('SUPPORT.STATUS.ALL') : t(`SUPPORT.STATUS.${value.toUpperCase()}`),
          }))}
        />
      </Box>

      <SwadhaarDataTable<SupportSession>
        columns={columns}
        data={rows}
        keyExtractor={(row) => row.sessionId}
        loading={loading}
        error={error}
        onRetry={load}
        hideToolbar
        page={page}
        rowsPerPage={rowsPerPage}
        totalCount={totalCount}
        onPageChange={setPage}
        onRowsPerPageChange={(size: number) => {
          setRowsPerPage(size);
          setPage(0);
        }}
        emptyMessage={t('SUPPORT.EMPTY')}
      />

      <CommonDialog
        open={Boolean(endTarget)}
        title={t('SUPPORT.END_TITLE')}
        confirmLabel={t('SUPPORT.END_SESSION')}
        cancelLabel={t('COMMON.CANCEL')}
        confirmVariant="danger"
        onConfirm={handleEnd}
        onClose={() => setEndTarget(null)}
        loading={ending}
      >
        <Typography sx={{ fontSize: '14px' }}>
          {t('SUPPORT.END_BODY', { name: endTarget?.targetName || endTarget?.targetUsername || '' })}
        </Typography>
      </CommonDialog>

      <CommonDialog
        open={Boolean(viewTarget)}
        title={t('SUPPORT.REQUESTS_TITLE', { name: viewTarget?.targetName || viewTarget?.targetUsername || '' })}
        cancelLabel={t('COMMON.CLOSE')}
        onClose={() => setViewTarget(null)}
        maxWidth="md"
      >
        {actions === null ? (
          <Typography sx={{ fontSize: '14px' }}>{t('COMMON.LOADING')}</Typography>
        ) : actions.length === 0 ? (
          <Typography sx={{ fontSize: '14px' }}>{t('SUPPORT.NO_REQUESTS')}</Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('SUPPORT.COLUMNS.TIME')}</TableCell>
                <TableCell>{t('SUPPORT.COLUMNS.METHOD')}</TableCell>
                <TableCell>{t('SUPPORT.COLUMNS.PATH')}</TableCell>
                <TableCell>{t('SUPPORT.COLUMNS.RESULT')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {actions.map((a, i) => (
                <TableRow key={`${a.at}-${i}`}>
                  <TableCell>{when(a.at)}</TableCell>
                  <TableCell>{a.method}</TableCell>
                  <TableCell sx={{ wordBreak: 'break-all' }}>{a.path}</TableCell>
                  <TableCell>{a.blocked ? t('SUPPORT.REFUSED') : t('SUPPORT.ALLOWED')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CommonDialog>

      <Snackbar
        open={feedback.open}
        autoHideDuration={4000}
        onClose={() => setFeedback((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert onClose={() => setFeedback((prev) => ({ ...prev, open: false }))} severity={feedback.severity} sx={{ width: '100%', borderRadius: '8px' }}>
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
