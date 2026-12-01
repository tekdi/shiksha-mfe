'use client';

import React, { useState, useEffect } from 'react';
import { Box, Typography, CircularProgress } from '@mui/material';
import CFLHeader from '../../../../../../libs/cfl/components/CFLHeader';
import ContentProgressView from '../../../../../../libs/cfl/components/ContentProgressView';
import { useCFLTrainers } from '../../../../../../libs/cfl/hooks/useCFL';
import { currentRoleDisplayName } from '@learner/utils/swadhaarRoles';
import { useTranslation } from '@shared-lib';

const PRIMARY = '#E6873C';

/**
 * Course-wise progress of the team (Task 19): the same server-scoped team and real LMS progress as
 * the dashboard's "Content progress" tab; no mock levels or made-up percentages.
 */
export default function ContentProgressPage() {
  const { t } = useTranslation();
  const [tenantId, setTenantId] = useState('');
  const [title, setTitle] = useState('');
  const { trainers, loading, error } = useCFLTrainers(tenantId);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setTenantId(localStorage.getItem('tenantId') || '');
      setTitle(currentRoleDisplayName());
    }
  }, []);

  return (
    <Box sx={{ pb: 10, bgcolor: '#fbfbfb', minHeight: '100vh' }}>
      <CFLHeader title={title} showBack />

      <Box sx={{ p: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 800, mb: 2, color: '#1C2B4A', fontSize: '16px' }}>
          {t('CFL_DASHBOARD.CONTENT_PROGRESS')}
        </Typography>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
            <CircularProgress sx={{ color: PRIMARY }} />
          </Box>
        ) : error ? (
          <Typography color="error" align="center">{error}</Typography>
        ) : (
          <ContentProgressView trainers={trainers} />
        )}
      </Box>
    </Box>
  );
}
