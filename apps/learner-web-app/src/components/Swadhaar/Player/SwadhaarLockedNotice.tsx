'use client';

import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import LockRoundedIcon from '@mui/icons-material/LockRounded';

const PRIMARY = '#E6873C';

/**
 * Shown in place of the player when a locked lesson is opened directly (deep link / URL): lessons open in
 * course order, each only after the one before it is done.
 */
export const SwadhaarLockedNotice: React.FC<{ nextTitle?: string; onGoToNext?: () => void }> = ({ nextTitle, onGoToNext }) => (
  <Box sx={{ p: 4, textAlign: 'center', bgcolor: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
    <Box sx={{ width: 56, height: 56, borderRadius: '50%', bgcolor: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <LockRoundedIcon sx={{ fontSize: 28, color: '#9CA3AF' }} />
    </Box>
    <Typography sx={{ fontSize: 16, fontWeight: 700, color: '#1F2937' }}>This lesson is locked</Typography>
    <Typography sx={{ fontSize: 13, color: '#4B5563', maxWidth: 420 }}>
      Lessons open in order. Finish the earlier lessons first{nextTitle ? ` — continue with “${nextTitle}”.` : '.'}
    </Typography>
    {onGoToNext && (
      <Button variant="contained" onClick={onGoToNext} sx={{ mt: 1, bgcolor: PRIMARY, textTransform: 'none', fontWeight: 700, boxShadow: 'none', '&:hover': { bgcolor: '#D1752D' } }}>
        {nextTitle ? 'Go to the next lesson to do' : 'Back'}
      </Button>
    )}
  </Box>
);

export default SwadhaarLockedNotice;
