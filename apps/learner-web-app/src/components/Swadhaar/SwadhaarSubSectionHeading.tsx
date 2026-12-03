'use client';

import React, { useEffect, useState } from 'react';
import { Box, Collapse, Typography, SxProps, Theme } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import ExpandLessRoundedIcon from '@mui/icons-material/ExpandLessRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';

const PRIMARY = '#E6873C';
const SUCCESS = '#4CAF50';

interface SubSectionLike {
  id: string;
  name: string;
  letter: string;
}

/** A sub-section is shown by its name only (admins number them in the title, e.g. "Sub section 3.2.1"). */
export const subSectionLabel = (subSection: SubSectionLike): string => subSection.name;

/** Whether the lesson at `index` is the first one of its sub-section (so a sub-heading goes before it). */
export const startsSubSection = (lessons: any[], index: number): boolean => {
  const sub = lessons[index]?.subSection;
  return Boolean(sub) && lessons[index - 1]?.subSection?.id !== sub.id;
};

/** Compact sub-heading row shown before the first lesson of a sub-section in a section's lesson list. */
export const SwadhaarSubSectionHeading: React.FC<{
  subSection: SubSectionLike;
  sx?: SxProps<Theme>;
}> = ({ subSection, sx }) => (
  <Typography
    sx={[
      { fontFamily: 'Inter', fontSize: 11, fontWeight: 700, color: '#1C2B4A', lineHeight: 1.3, mt: 1, mb: 1 },
      ...(Array.isArray(sx) ? sx : [sx]),
    ]}
  >
    {subSectionLabel(subSection)}
  </Typography>
);

interface GroupEntry<T> {
  item: T;
  /** Place of the item in the section's full lesson list */
  index: number;
}

interface LessonGroup<T> {
  subSection: SubSectionLike | null;
  entries: GroupEntry<T>[];
}

/** Splits a section's lessons into its own lessons and one group per sub-section, keeping their order */
export const groupBySubSection = <T extends { subSection?: SubSectionLike }>(items: T[]): LessonGroup<T>[] => {
  const groups: LessonGroup<T>[] = [];
  items.forEach((item, index) => {
    const sub = item.subSection || null;
    const last = groups[groups.length - 1];
    if (last && (last.subSection?.id || null) === (sub?.id || null)) last.entries.push({ item, index });
    else groups.push({ subSection: sub, entries: [{ item, index }] });
  });
  return groups;
};

interface SubSectionGroupProps {
  subSection: SubSectionLike;
  done: number;
  total: number;
  defaultOpen: boolean;
  children: React.ReactNode;
  sx?: SxProps<Theme>;
}

/** A sub-section inside its section: a header (name, lessons done) that opens and closes its lessons */
export const SwadhaarSubSectionGroup: React.FC<SubSectionGroupProps> = ({ subSection, done, total, defaultOpen, children, sx }) => {
  const [open, setOpen] = useState(defaultOpen);
  // Opens when the learner reaches it (e.g. Next from the previous sub-section)
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  const allDone = total > 0 && done >= total;
  return (
    <Box
      sx={[
        { border: `1px solid ${allDone ? SUCCESS : '#E5E7EB'}`, borderRadius: '12px', mb: 1.5, overflow: 'hidden', bgcolor: '#fff', flexShrink: 0 },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box
        role="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1.25, cursor: 'pointer', '&:hover': { bgcolor: '#F9FAFB' } }}
      >
        {allDone && <CheckCircleRoundedIcon sx={{ fontSize: 18, color: SUCCESS, flexShrink: 0 }} />}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontFamily: 'Inter', fontSize: 12, fontWeight: 700, color: '#1C2B4A', lineHeight: 1.3 }}>
            {subSectionLabel(subSection)}
          </Typography>
          <Typography sx={{ fontFamily: 'Inter', fontSize: 10, color: '#999999', mt: 0.2 }}>
            Completed {done}/{total} Lessons
          </Typography>
        </Box>
        {open ? (
          <ExpandLessRoundedIcon sx={{ color: allDone ? SUCCESS : PRIMARY }} />
        ) : (
          <ExpandMoreRoundedIcon sx={{ color: allDone ? SUCCESS : PRIMARY }} />
        )}
      </Box>
      <Collapse in={open}>
        <Box sx={{ pt: 1, pb: 0.5, px: 1, bgcolor: '#F9FAFB', borderTop: '1px solid #F3F4F6' }}>{children}</Box>
      </Collapse>
    </Box>
  );
};

interface SubSectionListProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => React.ReactNode;
  isDone: (item: T) => boolean;
  /** The lesson being played, if any: its sub-section starts open */
  activeId?: string;
  getId: (item: T) => string;
  groupSx?: SxProps<Theme>;
}

/**
 * A section's lessons with its sub-sections as collapsible groups: own lessons first, then each sub-section.
 * A group starts open when it holds the current lesson, or, with no current lesson, when it is the first group
 * that is not finished.
 */
export function SwadhaarSubSectionList<T extends { subSection?: SubSectionLike }>({
  items,
  renderItem,
  isDone,
  activeId,
  getId,
  groupSx,
}: SubSectionListProps<T>) {
  const groups = groupBySubSection(items);
  const firstOpenSub = groups.find(
    (g) => g.subSection && g.entries.some((e) => !isDone(e.item))
  )?.subSection?.id;
  return (
    <>
      {groups.map((group, gIdx) => {
        if (!group.subSection) {
          return <React.Fragment key={`own-${gIdx}`}>{group.entries.map((e) => renderItem(e.item, e.index))}</React.Fragment>;
        }
        const holdsActive = Boolean(activeId) && group.entries.some((e) => getId(e.item) === activeId);
        const defaultOpen = holdsActive || (!activeId && group.subSection.id === firstOpenSub);
        return (
          <SwadhaarSubSectionGroup
            key={group.subSection.id}
            subSection={group.subSection}
            done={group.entries.filter((e) => isDone(e.item)).length}
            total={group.entries.length}
            defaultOpen={defaultOpen}
            sx={groupSx}
          >
            {group.entries.map((e) => renderItem(e.item, e.index))}
          </SwadhaarSubSectionGroup>
        );
      })}
    </>
  );
}

export default SwadhaarSubSectionHeading;
