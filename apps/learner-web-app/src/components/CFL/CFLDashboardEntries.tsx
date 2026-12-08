'use client';

import React from 'react';
import { Box, Typography, LinearProgress } from '@mui/material';
import { useTranslation } from '@shared-lib';
import type { DashboardEntry } from '@learner/utils/swadhaarDashboardPaths';

const PRIMARY = '#E6873C';

interface CFLDashboardEntriesProps {
  entries: DashboardEntry[];
  /** The open tab (an entry id) */
  activeId: string | null;
  onChange: (entryId: string) => void;
}

/**
 * The reviewer dashboard's tabs, shared by mobile and desktop: one tab per learning path of each group the
 * Reviewer reviews, named after the path (with the group's name when the same path name is listed for several
 * groups). The open tab's group and progress summary sit under the tabs; its learner table follows below
 * (rendered by the page).
 */
const CFLDashboardEntries: React.FC<CFLDashboardEntriesProps> = ({ entries, activeId, onChange }) => {
  const { t } = useTranslation();
  const active = entries.find((e) => e.id === activeId) || entries[0] || null;
  if (!active) return null;

  // The same path name in several groups: the group tells the tabs apart
  const nameCount = new Map<string, number>();
  entries.forEach((e) => nameCount.set(e.name, (nameCount.get(e.name) || 0) + 1));
  const labelOf = (e: DashboardEntry) => ((nameCount.get(e.name) || 0) > 1 ? `${e.name} · ${e.groupName}` : e.name);

  return (
    <Box sx={{ mt: 1.5, mb: 2 }}>
      <Box
        role="tablist"
        sx={{
          display: 'flex',
          gap: 0.5,
          overflowX: 'auto',
          borderBottom: '1px solid #E5E7EB',
          mb: 2,
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        {entries.map((entry) => {
          const selected = entry.id === active.id;
          return (
            <Box
              key={entry.id}
              role="tab"
              aria-selected={selected}
              title={labelOf(entry)}
              onClick={() => onChange(entry.id)}
              sx={{
                flexShrink: 0,
                maxWidth: 320,
                px: 2,
                py: 1.25,
                cursor: 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: selected ? PRIMARY : '#6B7280',
                borderBottom: `3px solid ${selected ? PRIMARY : 'transparent'}`,
                '&:hover': { color: PRIMARY },
              }}
            >
              {labelOf(entry)}
            </Box>
          );
        })}
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#6B7280', mb: 0.75 }}>
            {active.groupName} · {active.learnerCount} {t('CFL_DASHBOARD.LEARNERS')} · {active.completedLearners}/
            {active.learnerCount} {t('CFL_DASHBOARD.LEARNERS_COMPLETED_NEW_CONTENT')}
          </Typography>
          <LinearProgress
            variant="determinate"
            value={active.averageProgress}
            sx={{ height: 6, borderRadius: 3, bgcolor: '#E5E7EB', '& .MuiLinearProgress-bar': { bgcolor: PRIMARY } }}
          />
        </Box>
        <Typography sx={{ fontFamily: 'Inter, sans-serif', fontWeight: 700, fontSize: 14, color: PRIMARY }}>
          {active.averageProgress}%
        </Typography>
      </Box>
    </Box>
  );
};

export default CFLDashboardEntries;
