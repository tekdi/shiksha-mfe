'use client';

import React from 'react';
import { Box, Typography, LinearProgress } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import { useTranslation } from '@shared-lib';
import type { DashboardEntry } from '@learner/utils/swadhaarDashboardPaths';

const PRIMARY = '#E6873C';

interface CFLDashboardEntriesProps {
  entries: DashboardEntry[];
  /** The opened entry: its list is replaced by a back bar with its name */
  openEntry: DashboardEntry | null;
  onOpen: (entryId: string) => void;
  onBack: () => void;
}

/**
 * The reviewer dashboard's first level, shared by mobile and desktop: one card per learning path the team is in
 * (a course assigned on its own is listed by the course name). Opening one shows its learner progress table;
 * the back bar above it returns to this list.
 */
const CFLDashboardEntries: React.FC<CFLDashboardEntriesProps> = ({ entries, openEntry, onOpen, onBack }) => {
  const { t } = useTranslation();

  if (openEntry) {
    return (
      <Box onClick={onBack} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', my: 1.5 }}>
        <ArrowBackRoundedIcon sx={{ fontSize: 20, color: PRIMARY }} />
        <Box>
          <Typography sx={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: PRIMARY, fontWeight: 600 }}>
            {t('LEARNER_APP.HOME.ALL_LEARNING_PATHS')}
          </Typography>
          <Typography sx={{ fontFamily: 'Open Sans', fontSize: 18, fontWeight: 700, color: '#1A1A1A' }}>
            {openEntry.name}
          </Typography>
          <Typography sx={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#6B7280' }}>
            {openEntry.groupName}
          </Typography>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ mt: 1.5 }}>
      {entries.map((entry) => (
        <Box
          key={entry.id}
          role="button"
          onClick={() => onOpen(entry.id)}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            p: 2,
            mb: 1.5,
            bgcolor: '#FFFFFF',
            border: '1px solid #E5E7EB',
            borderRadius: '12px',
            cursor: 'pointer',
            '&:hover': { borderColor: PRIMARY },
          }}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontFamily: 'Open Sans', fontWeight: 700, fontSize: 16, color: '#1A1A1A' }}>
              {entry.name}
            </Typography>
            <Typography sx={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#6B7280', mt: 0.25 }}>
              {entry.groupName}
            </Typography>
            <Typography sx={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#6B7280', mt: 0.25, mb: 1 }}>
              {entry.learnerCount} {t('CFL_DASHBOARD.LEARNERS')} · {entry.completedLearners}/{entry.learnerCount}{' '}
              {t('CFL_DASHBOARD.LEARNERS_COMPLETED_NEW_CONTENT')}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={entry.averageProgress}
              sx={{ height: 6, borderRadius: 3, bgcolor: '#E5E7EB', '& .MuiLinearProgress-bar': { bgcolor: PRIMARY } }}
            />
          </Box>
          <Typography sx={{ fontFamily: 'Inter, sans-serif', fontWeight: 700, fontSize: 14, color: PRIMARY }}>
            {entry.averageProgress}%
          </Typography>
          <ChevronRightRoundedIcon sx={{ color: '#9CA3AF' }} />
        </Box>
      ))}
    </Box>
  );
};

export default CFLDashboardEntries;
