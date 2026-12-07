'use client';

import React from 'react';
import { Box, Typography, LinearProgress } from '@mui/material';
import { useTranslation } from '@shared-lib';
import { INDIVIDUAL_TAB_ID, LearningPathGroup } from '@learner/utils/swadhaarLearningPaths';

const PRIMARY = '#E6873C';

interface SwadhaarLearningPathsProps {
  paths: LearningPathGroup[];
  /** "Individual Courses" tab is shown (the learner has courses assigned on their own) */
  hasIndividual: boolean;
  activeTabId: string | null;
  onTabChange: (tabId: string) => void;
  /** The open path, for its progress summary under the tabs (none on the individual tab) */
  openPath: LearningPathGroup | null;
}

/**
 * Tabs of the learner's learning paths, shared by the mobile and desktop home: one tab per path, named after it,
 * then "Individual Courses". The open path's progress summary sits under the tabs; its courses follow below
 * (rendered by the page).
 */
const SwadhaarLearningPaths: React.FC<SwadhaarLearningPathsProps> = ({
  paths,
  hasIndividual,
  activeTabId,
  onTabChange,
  openPath,
}) => {
  const { t } = useTranslation();

  const tab = (id: string, label: string) => {
    const active = activeTabId === id;
    return (
      <Box
        key={id}
        role="tab"
        aria-selected={active}
        onClick={() => onTabChange(id)}
        title={label}
        sx={{
          flexShrink: 0,
          maxWidth: 280,
          px: 2,
          py: 1.25,
          cursor: 'pointer',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          fontWeight: 700,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          color: active ? PRIMARY : '#6B7280',
          borderBottom: `3px solid ${active ? PRIMARY : 'transparent'}`,
          '&:hover': { color: PRIMARY },
        }}
      >
        {label}
      </Box>
    );
  };

  return (
    <Box sx={{ mb: 2 }}>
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
        {paths.map((path) => tab(path.id, path.name))}
        {hasIndividual && tab(INDIVIDUAL_TAB_ID, t('LEARNER_APP.HOME.INDIVIDUAL_COURSES'))}
      </Box>

      {openPath && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#6B7280', mb: 0.75 }}>
              {t('LEARNER_APP.HOME.COURSES_COMPLETED', {
                done: openPath.completedCourses,
                total: openPath.totalCourses,
              })}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={openPath.completionPercentage}
              sx={{
                height: 6,
                borderRadius: 3,
                bgcolor: '#E5E7EB',
                '& .MuiLinearProgress-bar': { bgcolor: PRIMARY },
              }}
            />
          </Box>
          <Typography sx={{ fontFamily: 'Inter, sans-serif', fontWeight: 700, fontSize: 14, color: PRIMARY }}>
            {openPath.completionPercentage}%
          </Typography>
        </Box>
      )}
    </Box>
  );
};

export default SwadhaarLearningPaths;
