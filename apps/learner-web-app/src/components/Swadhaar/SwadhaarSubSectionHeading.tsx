'use client';

import React from 'react';
import { Typography, SxProps, Theme } from '@mui/material';

interface SubSectionLike {
  id: string;
  name: string;
  letter: string;
}

/** "1.a · Name" when the section shows a number, else "a. Name". */
export const subSectionLabel = (subSection: SubSectionLike, sectionNumber?: number | string): string =>
  sectionNumber !== undefined && sectionNumber !== ''
    ? `${sectionNumber}.${subSection.letter} · ${subSection.name}`
    : `${subSection.letter}. ${subSection.name}`;

/** Whether the lesson at `index` is the first one of its sub-section (so a sub-heading goes before it). */
export const startsSubSection = (lessons: any[], index: number): boolean => {
  const sub = lessons[index]?.subSection;
  return Boolean(sub) && lessons[index - 1]?.subSection?.id !== sub.id;
};

/** Compact sub-heading row shown before the first lesson of a sub-section in a section's lesson list. */
export const SwadhaarSubSectionHeading: React.FC<{
  subSection: SubSectionLike;
  sectionNumber?: number | string;
  sx?: SxProps<Theme>;
}> = ({ subSection, sectionNumber, sx }) => (
  <Typography
    sx={[
      { fontFamily: 'Inter', fontSize: 11, fontWeight: 700, color: '#1C2B4A', lineHeight: 1.3, mt: 1, mb: 1 },
      ...(Array.isArray(sx) ? sx : [sx]),
    ]}
  >
    {subSectionLabel(subSection, sectionNumber)}
  </Typography>
);

export default SwadhaarSubSectionHeading;
