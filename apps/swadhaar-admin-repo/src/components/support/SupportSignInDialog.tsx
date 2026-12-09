import React, { useEffect, useState } from 'react';
import { Alert, Box, Typography } from '@mui/material';
import { useTranslation } from 'next-i18next';
import CommonDialog from '@/components/common/CommonDialog';
import CommonTextField from '@/components/common/CommonTextField';
import { learnerAppUrl, startSupportSession, supportSignInLink } from '@/services/SupportService';
import { apiErrorMessage } from '@/utils/concurrency';

export const SUPPORT_REASON_MIN = 5;
export const SUPPORT_REASON_MAX = 500;
export const SUPPORT_TICKET_MAX = 100;

export interface SupportSignInDialogProps {
  open: boolean;
  userId: string;
  userName: string;
  onClose: () => void;
  /** Called after the learner app tab was opened for the new session */
  onStarted: (sessionId: string) => void;
}

/**
 * Asks for the reason and ticket, starts the support session and opens the learner app in a new tab.
 * The tab is opened first, on the click, so the browser does not treat it as a pop-up; it is closed again if the
 * session can't be started. The tab gets only the one-time code (valid for 60 seconds), never a token.
 */
const SupportSignInDialog: React.FC<SupportSignInDialogProps> = ({ open, userId, userName, onClose, onStarted }) => {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [ticket, setTicket] = useState('');
  const [errors, setErrors] = useState<{ reason?: string; ticket?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setTicket('');
    setErrors({});
    setServerError(null);
  }, [open]);

  const handleStart = async () => {
    const found: { reason?: string; ticket?: string } = {};
    if (reason.trim().length < SUPPORT_REASON_MIN) found.reason = t('SUPPORT.ERRORS.REASON_SHORT', { min: SUPPORT_REASON_MIN });
    if (!ticket.trim()) found.ticket = t('SUPPORT.ERRORS.TICKET_REQUIRED');
    setErrors(found);
    if (found.reason || found.ticket) return;
    if (!learnerAppUrl()) {
      setServerError(t('SUPPORT.ERRORS.APP_URL_MISSING'));
      return;
    }

    setSaving(true);
    setServerError(null);
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const started = await startSupportSession(userId, reason.trim(), ticket.trim());
      if (tab) {
        tab.location.href = supportSignInLink(started.code);
      } else {
        window.open(supportSignInLink(started.code), '_blank');
      }
      onStarted(started.sessionId);
      onClose();
    } catch (err) {
      tab?.close();
      setServerError(apiErrorMessage(err) || t('SUPPORT.ERRORS.START_FAILED'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <CommonDialog
      open={open}
      title={t('SUPPORT.DIALOG.TITLE', { name: userName })}
      confirmLabel={t('SUPPORT.DIALOG.START')}
      cancelLabel={t('COMMON.CANCEL')}
      onConfirm={handleStart}
      onClose={saving ? () => undefined : onClose}
      loading={saving}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 0.5 }}>
        <Alert severity="warning" sx={{ borderRadius: '8px' }}>
          {t('SUPPORT.DIALOG.WARNING')}
        </Alert>
        {serverError && <Alert severity="error">{serverError}</Alert>}
        <CommonTextField
          label={t('SUPPORT.DIALOG.TICKET')}
          value={ticket}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTicket(e.target.value)}
          inputProps={{ maxLength: SUPPORT_TICKET_MAX }}
          error={Boolean(errors.ticket)}
          helperText={errors.ticket}
          required
        />
        <CommonTextField
          label={t('SUPPORT.DIALOG.REASON')}
          value={reason}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReason(e.target.value)}
          inputProps={{ maxLength: SUPPORT_REASON_MAX }}
          error={Boolean(errors.reason)}
          helperText={errors.reason || t('SUPPORT.DIALOG.REASON_HINT')}
          multiline
          minRows={3}
          required
        />
        <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{t('SUPPORT.DIALOG.RULES')}</Typography>
      </Box>
    </CommonDialog>
  );
};

export default SupportSignInDialog;
