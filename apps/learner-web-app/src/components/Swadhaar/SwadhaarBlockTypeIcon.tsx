'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import PictureAsPdfRoundedIcon from '@mui/icons-material/PictureAsPdfRounded';
import FlagRoundedIcon from '@mui/icons-material/FlagRounded';
import SummarizeRoundedIcon from '@mui/icons-material/SummarizeRounded';
import HelpOutlineRoundedIcon from '@mui/icons-material/HelpOutlineRounded';
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded';
import ImageRoundedIcon from '@mui/icons-material/ImageRounded';
import AssignmentTurnedInRoundedIcon from '@mui/icons-material/AssignmentTurnedInRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import { BLOCK_KIND_LABELS, SwadhaarBlockKind, blockKindOf } from '@learner/utils/swadhaarProgression';

const ICONS: Record<SwadhaarBlockKind, React.ElementType> = {
  video: PlayCircleOutlineRoundedIcon,
  pdf: PictureAsPdfRoundedIcon,
  objectives: FlagRoundedIcon,
  summary: SummarizeRoundedIcon,
  faq: HelpOutlineRoundedIcon,
  intro: ArticleRoundedIcon,
  hook: ArticleRoundedIcon,
  concept: ArticleRoundedIcon,
  analysis: ArticleRoundedIcon,
  text: ArticleRoundedIcon,
  image: ImageRoundedIcon,
  assessment: AssignmentTurnedInRoundedIcon,
  link: LinkRoundedIcon,
  lesson: MenuBookRoundedIcon,
};

/** Icon of a lesson's block type (from its format / subFormat). */
export const SwadhaarBlockTypeIcon: React.FC<{ format?: string; subFormat?: string; size?: number; color?: string }> = ({
  format,
  subFormat,
  size = 14,
  color = '#6B7280',
}) => {
  const Icon = ICONS[blockKindOf(format, subFormat)];
  return <Icon sx={{ fontSize: size, color, flexShrink: 0 }} />;
};

/** Icon + label of a lesson's block type, for the outlines' lesson subtitle. */
export const SwadhaarBlockTypeLabel: React.FC<{ format?: string; subFormat?: string; color?: string; fontSize?: number }> = ({
  format,
  subFormat,
  color = '#999999',
  fontSize = 10,
}) => (
  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
    <SwadhaarBlockTypeIcon format={format} subFormat={subFormat} size={fontSize + 3} color={color} />
    <Typography component="span" sx={{ fontSize, color, fontFamily: 'Inter', fontWeight: 400 }}>
      {BLOCK_KIND_LABELS[blockKindOf(format, subFormat)]}
    </Typography>
  </Box>
);

export default SwadhaarBlockTypeIcon;
