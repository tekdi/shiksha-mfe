import { isValidMinutes, sanitizeMinutes, MINUTES_ERROR, MINUTES_MAX_DIGITS } from '@/utils/minutesInput';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import {
  Box,
  Typography,
  Button,
  Paper,
  Grid,
  TextField,
  IconButton,
  Chip,
  Tooltip,
  Alert,
  Snackbar,
  Dialog,
  Checkbox,
  CircularProgress,
  LinearProgress,
} from '@mui/material';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import CloseIcon from '@mui/icons-material/Close';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import ImageIcon from '@mui/icons-material/Image';
import QuizOutlinedIcon from '@mui/icons-material/QuizOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { resolveMediaUrl } from '@/utils/API/APIEndpoints';
import nextI18NextConfig from '../../../../../../next-i18next.config.js';
import {
  getCourseHierarchy,
  createModule,
  updateModule,
  updateLmsLesson,
  createTextLesson,
  createImageLesson,
  createTestLesson,
  uploadLessonImage,
  IMAGE_UPLOAD_TYPES,
  IMAGE_UPLOAD_MAX_BYTES,
  CreateModulePayload,
  CourseHierarchy,
  getLmsLessons,
} from '@/services/CourseService';
import RichTextField from '@/components/content/RichTextField';
import AssessmentBuilder, { CreatedAssessment, readHierarchyQuestions } from '@/components/content/AssessmentBuilder';
import VideoLessonForm from '@/components/content/VideoLessonForm';
import PdfLessonForm from '@/components/content/PdfLessonForm';
import type { CreatedLessonItem } from '@/components/content/ContentFormParts';
import useFormDraft from '@/hooks/useFormDraft';
import { sectionNumberOf, subSectionPrefix } from '@/utils/subSections';
import {
  COURSE_ITEM_SECTION_TITLES,
  CourseItemKind,
  isCourseItemKind,
  normalizeCourseOrder,
  setCourseItem,
} from '@/utils/courseLevelItems';
import DraftRestoredBanner from '@/components/common/DraftRestoredBanner';
import AssessmentService from '@/services/AssessmentService';
import { searchContentLibrary } from '@/services/ContentLibraryService';

export interface VideoItem {
  id: string;
  /** LMS lesson this video is, when it was picked from the library */
  lessonId?: string;
  title: string;
  duration?: string;
  sourceUrl?: string;
}

export interface FaqItem {
  id: string;
  question: string;
  /** HTML */
  answer: string;
}

export type SectionBlockType =
  | 'INTRO'
  | 'HOOK'
  | 'VIDEO WATCH'
  | 'CONCEPT'
  | 'ANALYSIS'
  | 'TEXT'
  | 'IMAGE'
  | 'PDF'
  | 'OBJECTIVES'
  | 'SUMMARY'
  | 'FAQ'
  | 'ASSESSMENT';

export interface SectionBlock {
  id: string;
  /** LMS lesson this block is, for PDFs picked from the library or lessons already in the module */
  lessonId?: string;
  type: SectionBlockType;
  /** Editable block title, saved as the lesson title (the type is read back from the subformat, never the title) */
  title?: string;
  /** Text blocks, image caption: HTML */
  text?: string;
  videos?: VideoItem[];
  /** PDF: file url. Image: the uploaded image url as the LMS returned it */
  mediaUrl?: string;
  mediaName?: string;
  /** FAQ block */
  faqs?: FaqItem[];
  /** Image block: alt text (params.alt) */
  alt?: string;
  /** Image block: upload progress 0-100 while uploading (not saved) */
  uploadProgress?: number | null;
  /** Assessment block: test id (lesson source) and, when known, its question count */
  testId?: string;
  testTitle?: string;
  questionCount?: number;
  testDescription?: string;
}

export interface ContentMediaItem {
  id: string;
  title: string;
  duration: string;
  url: string;
  source?: string;
}

type MediaRow = [id: string, title: string, duration: string, url: string, source: string];

const toMediaItems = (rows: MediaRow[]): ContentMediaItem[] =>
  rows.map(([id, title, duration, url, source]) => ({ id, title, duration, url, source }));

// Curated fallback video lessons matching the Aspire LMS API & prototype
const FALLBACK_VIDEOS: ContentMediaItem[] = toMediaItems([
  ['2e4bff91-8351-4a6f-b78d-cc25f6103377', 'video', '10 min · Video link', 'https://youtu.be/nlhO51MZtuk', 'youtube.url'],
  ['vid-proto-1', 'Life Cycle Needs | Episode 3 | Budgeting – Anita Ki Diary Ka Raaz', '1:43', 'https://www.youtube.com/watch?v=EUPk_ThuWXI', 'YouTube'],
  ['vid-proto-2', 'Understanding money in daily life', '[—]', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Library'],
  ['vid-proto-3', 'Lifecycle Needs', '6:50', 'https://www.youtube.com/watch?v=EUPk_ThuWXI', 'Library'],
  ['vid-proto-4', 'Swadhaar FinAccess Product Camp', '1:07', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Library'],
  ['vid-proto-5', '1.1 Introduction to Financial Planning & Family Needs', '3:45', 'https://www.youtube.com/watch?v=EUPk_ThuWXI', 'YouTube'],
  ['vid-proto-6', 'Emergency Savings Fund & Daily Banking', '4:20', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Library'],
]);

// Curated fallback PDF guides matching the Aspire LMS API & prototype
const FALLBACK_PDFS: ContentMediaItem[] = toMediaItems([
  ['080e3855-65f4-41ab-8b6e-cdd69f1b0bb1', 'PDF Testing 19th Jan', 'PDF Guide', 'https://aspire-leaders-assets-qa.s3.us-east-1.amazonaws.com/lms/lessons/file_1768806247619_5ccd8c.pdf', 'pdf'],
  ['pdf-proto-1', 'Swadhaar Household Budgeting Workbook', '6 pages', 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf', 'PDF Guide'],
  ['pdf-proto-2', 'Financial Goals & Life Cycle Roadmap Worksheet', '4 pages', 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf', 'PDF Worksheet'],
  ['pdf-proto-3', 'Learner Handbook: Savings, Accounts & Security', '12 pages', 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf', 'PDF Handbook'],
  ['pdf-proto-4', 'Daily Expense Tracker & Savings Log', '2 pages', 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf', 'PDF Log'],
]);

// Lower-cased format hints of an LMS lesson and its media, used to tell videos from PDFs
const getLessonMediaFacts = (l: any) => ({
  format: String(l.format || '').toLowerCase(),
  subFormat: String(l.subFormat || '').toLowerCase(),
  mediaFormat: String(l.media?.format || '').toLowerCase(),
  mediaSubFormat: String(l.media?.subFormat || '').toLowerCase(),
  source: String(l.media?.source || l.media?.path || '').toLowerCase(),
});

// Helper to determine if an LMS lesson is a video
const isVideoLesson = (l: any): boolean => {
  const { format, subFormat, mediaFormat, mediaSubFormat, source } = getLessonMediaFacts(l);

  return (
    format === 'video' ||
    mediaFormat === 'video' ||
    subFormat.includes('video') ||
    subFormat.includes('youtube') ||
    mediaSubFormat.includes('video') ||
    mediaSubFormat.includes('youtube') ||
    source.includes('youtube.com') ||
    source.includes('youtu.be') ||
    source.endsWith('.mp4') ||
    source.endsWith('.webm')
  );
};

// Helper to determine if an LMS lesson is a PDF / document
const isPdfLesson = (l: any): boolean => {
  const { format, subFormat, mediaFormat, mediaSubFormat, source } = getLessonMediaFacts(l);

  return (
    format === 'document' ||
    format === 'pdf' ||
    subFormat === 'pdf' ||
    mediaFormat === 'document' ||
    mediaFormat === 'pdf' ||
    mediaSubFormat === 'pdf' ||
    source.endsWith('.pdf') ||
    source.includes('.pdf?') ||
    l.title?.toLowerCase().includes('.pdf')
  );
};

const DEFAULT_INTRO_TEXT =
  'Now that you understand how financial planning helps households prepare for different needs and goals, the next step is to understand how families can manage their available income and expenses.';

// An LMS PDF lesson has format "document" and subFormat "pdf", so both are matched
const getLessonFormat = (l: any): string =>
  `${l.format || l.primaryCategory || ''} ${l.subFormat || ''}`.trim().toLowerCase();

const buildVideoBlock = (l: any, lIdx: number): SectionBlock => ({
  id: l.lessonId || `blk-vid-${lIdx}-${Date.now()}`,
  type: 'VIDEO WATCH',
  videos: [
    {
      id: `vid-${lIdx}`,
      lessonId: l.lessonId,
      title: l.title || 'Video Lesson',
      duration: l.idealTime ? `${l.idealTime} min` : l.duration || 'Video link',
      sourceUrl: resolveMediaUrl(l.media?.source || l.media?.path || l.media?.url || l.mediaUrl || ''),
    },
  ],
});

const buildPdfBlock = (l: any, lIdx: number): SectionBlock => ({
  id: l.lessonId || `blk-pdf-${lIdx}-${Date.now()}`,
  lessonId: l.lessonId,
  type: 'PDF',
  title: l.title || 'PDF Document',
  mediaName: l.title || 'PDF Document',
  mediaUrl: resolveMediaUrl(l.media?.path || l.media?.source || l.media?.url || l.mediaUrl || l.downloadUrl || ''),
  text: l.description || '',
});

// An Image block is an image lesson: the url is its media source (mediaContentSource), the caption its description
const buildImageBlock = (l: any, lIdx: number): SectionBlock => ({
  id: l.lessonId || `blk-img-${lIdx}-${Date.now()}`,
  lessonId: l.lessonId,
  type: 'IMAGE',
  title: l.title || 'Image',
  mediaName: l.title || 'Image',
  mediaUrl: l.media?.source || l.media?.path || l.media?.url || l.mediaUrl || '',
  alt: l.params?.alt || '',
  text: l.description || '',
});

// An Assessment block is a test lesson: the test id is its media source
const buildAssessmentBlock = (l: any, lIdx: number): SectionBlock => ({
  id: l.lessonId || `blk-test-${lIdx}-${Date.now()}`,
  lessonId: l.lessonId,
  type: 'ASSESSMENT',
  title: l.title || 'Assessment',
  testId: l.media?.source || l.media?.path || l.mediaContentSource || '',
  testDescription: l.description || '',
});

// Subformat of the text lesson each text block is saved as (the editor reads the block type back from it)
const TEXT_BLOCK_SUBFORMATS: Partial<Record<SectionBlockType, string>> = {
  INTRO: 'text.intro',
  HOOK: 'text.hook',
  CONCEPT: 'text.concept',
  ANALYSIS: 'text.analysis',
  OBJECTIVES: 'text.objectives',
  SUMMARY: 'text.summary',
  FAQ: 'text.faq',
  TEXT: 'text',
};

// Default block titles (saved as the lesson title unless the admin renames the block)
const BLOCK_TITLES: Partial<Record<SectionBlockType, string>> = {
  INTRO: 'Intro',
  HOOK: 'Hook',
  CONCEPT: 'Concept',
  ANALYSIS: 'Analysis',
  OBJECTIVES: 'Objectives',
  SUMMARY: 'Summary',
  FAQ: 'FAQ',
  TEXT: 'Text',
  IMAGE: 'Image',
  ASSESSMENT: 'Assessment',
  PDF: 'PDF',
  'VIDEO WATCH': 'Video',
};

const getDefaultBlockTitle = (type: SectionBlockType): string => BLOCK_TITLES[type] || 'Text';

const TEXT_SUBFORMAT_TO_TYPE: Record<string, SectionBlockType> = Object.fromEntries(
  Object.entries(TEXT_BLOCK_SUBFORMATS).map(([type, subFormat]) => [subFormat, type as SectionBlockType])
);

// Older lessons: [subformat keyword, block type], in match order
const LEGACY_TEXT_KEYWORDS: Array<[string, SectionBlockType]> = [
  ['objectives', 'OBJECTIVES'],
  ['summary', 'SUMMARY'],
  ['faq', 'FAQ'],
  ['hook', 'HOOK'],
  ['concept', 'CONCEPT'],
  ['analysis', 'ANALYSIS'],
  ['intro', 'INTRO'],
];

let faqSeq = 0;
const newFaqId = () => `faq-${Date.now()}-${++faqSeq}`;

const readFaqs = (raw: unknown): FaqItem[] =>
  Array.isArray(raw)
    ? raw.map((f: any) => ({ id: newFaqId(), question: String(f?.question ?? ''), answer: String(f?.answer ?? '') }))
    : [];

const buildTextBlock = (l: any, lIdx: number, subFormat: string): SectionBlock => {
  const legacy = LEGACY_TEXT_KEYWORDS.find(([keyword]) => subFormat.includes(keyword));
  const type: SectionBlockType = TEXT_SUBFORMAT_TO_TYPE[subFormat] ?? (legacy ? legacy[1] : 'TEXT');
  return {
    id: l.lessonId || `blk-${type.toLowerCase()}-${lIdx}-${Date.now()}`,
    lessonId: l.lessonId,
    type,
    title: l.title || getDefaultBlockTitle(type),
    text: type === 'FAQ' ? '' : l.description || '',
    faqs: type === 'FAQ' ? readFaqs(l.params?.faqs) : undefined,
  };
};

/**
 * Map an LMS lesson of a module to an editor block. The type comes from the lesson's format / subformat only,
 * never from its title, so renamed blocks ("Hook 2", "Why budgets matter") load back as the right type.
 */
const mapLessonToBlock = (l: any, lIdx: number): SectionBlock => {
  const format = String(l.format || '').toLowerCase();
  const subFormat = String(l.subFormat || l.media?.subFormat || '').toLowerCase();
  if (format === 'test' || subFormat === 'assessment') return buildAssessmentBlock(l, lIdx);
  if (format === 'image' || subFormat === 'image') return buildImageBlock(l, lIdx);
  if (format === 'video' || subFormat.includes('video') || subFormat.includes('youtube')) return buildVideoBlock(l, lIdx);
  if (format === 'document' || format === 'pdf' || subFormat === 'pdf') return buildPdfBlock(l, lIdx);
  if (format.includes('text') || subFormat.startsWith('text')) return buildTextBlock(l, lIdx, subFormat);
  // Lessons with neither a known format nor subformat
  const fmt = getLessonFormat(l);
  if (fmt.includes('video')) return buildVideoBlock(l, lIdx);
  if (fmt.includes('pdf')) return buildPdfBlock(l, lIdx);
  return buildTextBlock(l, lIdx, subFormat);
};

const getVideoDuration = (l: any): string => {
  if (l.idealTime) return `${l.idealTime} min`;
  return l.duration ? String(l.duration) : '[—]';
};

const toVideoMediaItem = (l: any): ContentMediaItem => ({
  id: l.lessonId,
  title: l.title || 'Video Lesson',
  duration: getVideoDuration(l),
  url: l.media?.source || l.media?.path || 'https://www.youtube.com/watch?v=EUPk_ThuWXI',
  source: l.subFormat || 'LMS Video',
});

const toPdfMediaItem = (l: any): ContentMediaItem => ({
  id: l.lessonId,
  title: l.title || 'PDF Document',
  duration: l.idealTime ? `${l.idealTime} min read` : 'PDF Guide',
  url: l.media?.source || l.media?.path || '',
  source: l.subFormat || 'PDF',
});

// API items first, followed by the fallback items that the API did not already return
const mergeWithFallback = (apiItems: ContentMediaItem[], fallback: ContentMediaItem[]): ContentMediaItem[] => [
  ...apiItems,
  ...fallback.filter((fb) => !apiItems.some((a) => a.id === fb.id || a.title === fb.title)),
];

// State derived from an existing module that is opened for editing
const getEditModuleState = (targetModule: any) => {
  // Lessons are listed in their saved order
  const lessons: any[] = [...(targetModule.lessons || [])].sort(
    (a, b) => (a.ordering ?? Number.MAX_SAFE_INTEGER) - (b.ordering ?? Number.MAX_SAFE_INTEGER)
  );
  return {
    title: targetModule.title || '',
    duration: targetModule.duration ? String(targetModule.duration) : '',
    sectionPrefix: `1.${targetModule.ordering || 1}`,
    lessonIds: new Set<string>(lessons.map((l: any) => l.lessonId).filter(Boolean)),
    blocks: lessons.map((lesson, lessonIdx) => mapLessonToBlock(lesson, lessonIdx)),
  };
};

const findTargetModule = (rawModules: any[], moduleId: unknown): any => {
  if (!moduleId) return null;
  const matches = (m: any) => m.moduleId === moduleId || m.id === moduleId;
  // A sub-section is found inside its section
  return rawModules.find(matches) || rawModules.flatMap((m: any) => m.submodules || []).find(matches) || null;
};

/** Where a sub-section sits: its section and its ordering within it (null for a top-level section) */
export interface SubSectionPlacement {
  parentId: string;
  ordering: number;
}

const createVideoItems = (selected: ContentMediaItem[], stamp: number): VideoItem[] =>
  selected.map((v) => ({
    id: `vid-${stamp}-${v.id}`,
    lessonId: v.id,
    title: v.title,
    duration: v.duration.includes('link') ? v.duration : `${v.duration} · Video link`,
    sourceUrl: v.url,
  }));

// Point an existing PDF block at the first selected library item (that lesson then is the block)
const replaceBlockMedia = (
  prev: SectionBlock[],
  targetBlockId: string,
  first: ContentMediaItem | undefined
): SectionBlock[] =>
  prev.map((b) =>
    b.id === targetBlockId && first
      ? { ...b, lessonId: first.id, title: first.title, mediaName: first.title, mediaUrl: first.url || b.mediaUrl }
      : b
  );

const addVideosToBlocks = (
  prev: SectionBlock[],
  selected: ContentMediaItem[],
  targetBlockId: string | null,
  stamp: number
): SectionBlock[] => {
  const newVideoItems = createVideoItems(selected, stamp);
  if (targetBlockId) {
    // Append to the specific VIDEO WATCH block
    return prev.map((b) =>
      b.id === targetBlockId ? { ...b, videos: [...(b.videos || []), ...newVideoItems] } : b
    );
  }
  // Insert a new VIDEO WATCH block
  return [...prev, { id: `blk-${stamp}`, type: 'VIDEO WATCH', videos: newVideoItems }];
};

const addPdfsToBlocks = (
  prev: SectionBlock[],
  selected: ContentMediaItem[],
  targetBlockId: string | null,
  stamp: number
): SectionBlock[] => {
  if (targetBlockId) return replaceBlockMedia(prev, targetBlockId, selected[0]);
  const newPdfBlocks: SectionBlock[] = selected.map((p, idx) => ({
    id: `blk-pdf-${stamp}-${idx}`,
    lessonId: p.id,
    type: 'PDF',
    title: p.title,
    mediaName: p.title,
    mediaUrl: p.url,
    text: '',
  }));
  return [...prev, ...newPdfBlocks];
};

const slugify = (text: string): string => {
  let out = '';
  for (const ch of text.toLowerCase()) {
    const isAlnum = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9');
    if (isAlnum) {
      out += ch;
    } else if (!out.endsWith('-')) {
      out += '-';
    }
  }
  if (out.startsWith('-')) out = out.slice(1);
  if (out.endsWith('-')) out = out.slice(0, -1);
  return out;
};

// Alias matching the title (kept as is when it ends with a number, otherwise suffixed with a random number)
const buildAlias = (effectiveTitle: string): string => {
  const cleanSlug = slugify(effectiveTitle) || 'module';
  return /\d$/.test(cleanSlug) ? cleanSlug : `${cleanSlug}-${Math.floor(100 + Math.random() * 900)}`;
};

// Numeric ordering from the section prefix (e.g. "1.2" -> 2), falling back to the next free position
const computeOrdering = (sectionPrefix: string, moduleCount: number): number => {
  const prefixParts = sectionPrefix.split('.');
  const parsedOrder = prefixParts.length > 1 ? Number.parseInt(prefixParts[1], 10) : Number.parseInt(sectionPrefix, 10);
  return !Number.isNaN(parsedOrder) && parsedOrder > 0 ? parsedOrder : moduleCount + 1;
};

const buildLocalChildren = (blocks: SectionBlock[], status: string) =>
  blocks.flatMap((b) => {
    if (b.type === 'VIDEO WATCH' && b.videos?.length) {
      return b.videos.map((v, i) => ({
        identifier: v.id || `vid-${i}`,
        lessonId: v.id || `vid-${i}`,
        name: v.title || 'Video Lesson',
        primaryCategory: 'Course Unit',
        format: 'video',
        status,
        idealTime: Number.parseInt(v.duration ?? '', 10) || 5,
      }));
    }
    if (b.type === 'PDF') {
      return [{
        identifier: b.id,
        lessonId: b.id,
        name: b.mediaName || 'PDF Document',
        primaryCategory: 'Course Unit',
        format: 'pdf',
        status,
        idealTime: 10,
      }];
    }
    return [];
  });

// Persist a module to localStorage so it is immediately visible in the Course Details page
const saveModuleLocally = (courseId: string, newModule: Record<string, unknown>, onError: () => void) => {
  if (typeof window === 'undefined') return;
  try {
    const storageKey = `swadhaar_custom_modules_${courseId}`;
    const existing = JSON.parse(localStorage.getItem(storageKey) || '[]');
    localStorage.setItem(storageKey, JSON.stringify([...existing, newModule]));
  } catch {
    onError();
  }
};

const getSaveSuccessMessage = (title: string, status: string, failedAttach: number): string => {
  if (failedAttach > 0) {
    return `Section "${title}" saved, but ${failedAttach} lesson(s) could not be added to it.`;
  }
  return status === 'draft'
    ? `Section "${title}" saved as draft successfully!`
    : `Section "${title}" published successfully!`;
};

const getSaveErrorMessage = (err: any): string => {
  if (err?.response?.status === 401) {
    return 'Your session has expired. Please log in again and save the section.';
  }
  return (
    err?.response?.data?.params?.errmsg ||
    err?.response?.data?.params?.err ||
    err?.message ||
    'Failed to save section.'
  );
};

// Lessons the blocks point to, in block order
const collectBlockLessonIds = (blocks: SectionBlock[]): string[] =>
  blocks
    .flatMap((b) => (b.type === 'VIDEO WATCH' ? (b.videos || []).map((v) => v.lessonId) : [b.lessonId]))
    .filter((lessonId): lessonId is string => Boolean(lessonId));

const toLessonHtml = (text: string): string => (text.trim().startsWith('<') ? text : `<p>${text}</p>`);

// Dates formatted as YYYY-MM-DDT00:00:00Z matching Aspire LMS standard
const getModuleDates = () => {
  const now = new Date();
  const startDatetime = `${now.toISOString().split('T')[0]}T00:00:00Z`;
  const endDate = new Date(now.getTime() + 28 * 24 * 60 * 60 * 1000);
  const endDatetime = `${endDate.toISOString().split('T')[0]}T00:00:00Z`;
  return { startDatetime, endDatetime };
};

const stripHtmlTags = (html: string): string => {
  let out = '';
  let i = 0;
  while (i < html.length) {
    const start = html.indexOf('<', i);
    if (start === -1) break;
    const end = html.indexOf('>', start + 1);
    if (end === -1) break;
    out += html.slice(i, start);
    i = end + 1;
  }
  return out + html.slice(i);
};

// Blocks with their own body; every other block is a rich-text block
const NON_TEXT_BLOCK_TYPES = new Set<SectionBlockType>(['VIDEO WATCH', 'PDF', 'IMAGE', 'FAQ', 'ASSESSMENT']);

type MediaTab = 'videos' | 'pdfs';

const MEDIA_TAB_TITLES: Record<MediaTab, string> = { videos: 'Videos', pdfs: 'PDFs' };

const MEDIA_SEARCH_PLACEHOLDERS: Record<MediaTab, string> = {
  videos: 'Search published video lessons...',
  pdfs: 'Search published PDF documents...',
};

const MEDIA_TAB_BLOCK_NAMES: Record<MediaTab, string> = { videos: 'Video Watch', pdfs: 'PDF' };

// [empty label, singular, plural] of the "Add" button per media tab
const MEDIA_ADD_LABELS: Record<MediaTab, [string, string, string]> = {
  videos: ['Add videos', 'video', 'videos'],
  pdfs: ['Add PDFs', 'PDF', 'PDFs'],
};

const getAddMediaLabel = (tab: MediaTab, selectedCount: number): string => {
  const [emptyLabel, singular, plural] = MEDIA_ADD_LABELS[tab];
  if (selectedCount === 0) return emptyLabel;
  return `Add ${selectedCount} ${selectedCount === 1 ? singular : plural}`;
};

const getCourseLabel = (course: CourseHierarchy | null): string => {
  if (!course?.title) return 'Loading course...';
  const aliasSuffix = course.alias ? ` (${course.alias})` : '';
  return `${course.title}${aliasSuffix}`;
};

const DEFAULT_BADGE_STYLE = { backgroundColor: '#F4F4F5', color: '#27272A' };

const BADGE_STYLES: Record<string, { backgroundColor: string; color: string }> = {
  INTRO: { backgroundColor: '#EEEDE9', color: '#3D3B37' },
  HOOK: { backgroundColor: '#FEF3C7', color: '#92400E' },
  CONCEPT: { backgroundColor: '#E0E7FF', color: '#3730A3' },
  ANALYSIS: { backgroundColor: '#F3E8FF', color: '#6B21A8' },
  'VIDEO WATCH': { backgroundColor: '#FCE7F3', color: '#9D174D' },
  PDF: { backgroundColor: '#FEE2E2', color: '#991B1B' },
  IMAGE: { backgroundColor: '#E0F2FE', color: '#075985' },
  OBJECTIVES: { backgroundColor: '#DCFCE7', color: '#166534' },
  SUMMARY: { backgroundColor: '#CCFBF1', color: '#115E59' },
  FAQ: { backgroundColor: '#FFEDD5', color: '#9A3412' },
  ASSESSMENT: { backgroundColor: '#EDE9FE', color: '#5B21B6' },
};

const getBadgeStyle = (type: SectionBlockType) => BADGE_STYLES[type] ?? DEFAULT_BADGE_STYLE;

const DEFAULT_PLACEHOLDER = 'Enter text content here...';

const BLOCK_PLACEHOLDERS: Record<string, string> = {
  INTRO: 'Enter section introduction and overview for learners...',
  HOOK: 'Hook: Pose an intriguing question, real-life problem, or engaging scenario...',
  CONCEPT: 'Concept: Clearly explain the core financial principle or concept...',
  ANALYSIS: 'Analysis: Provide breakdown of numbers, comparisons, or practical case study...',
};

// Translated placeholders of the newer text blocks
const BLOCK_PLACEHOLDER_KEYS: Partial<Record<SectionBlockType, string>> = {
  OBJECTIVES: 'SECTION_BLOCKS.OBJECTIVES_PLACEHOLDER',
  SUMMARY: 'SECTION_BLOCKS.SUMMARY_PLACEHOLDER',
};

const getPlaceholder = (type: SectionBlockType, t: (key: string) => string) => {
  const key = BLOCK_PLACEHOLDER_KEYS[type];
  if (key) return t(key);
  return BLOCK_PLACEHOLDERS[type] ?? DEFAULT_PLACEHOLDER;
};

const renameVideoInBlocks = (
  blocks: SectionBlock[],
  blockId: string,
  videoId: string,
  title: string
): SectionBlock[] =>
  blocks.map((b) => {
    if (b.id !== blockId) return b;
    return { ...b, videos: (b.videos || []).map((v) => (v.id === videoId ? { ...v, title } : v)) };
  });

interface HierarchySetters {
  setCourse: (course: CourseHierarchy) => void;
  setBlocks: (blocks: SectionBlock[]) => void;
  setSectionPrefix: (prefix: string) => void;
  setTitle: (title: string) => void;
  setDuration: (duration: string) => void;
  attachedLessonIds: { current: Set<string> };
  placement: { current: SubSectionPlacement | null };
}

const COURSE_ITEM_BLOCK_TYPES: Record<CourseItemKind, SectionBlockType> = {
  objectives: 'OBJECTIVES',
  summary: 'SUMMARY',
  faq: 'FAQ',
  assessment: 'ASSESSMENT',
};

/** The one block a new course-level item section opens with */
const courseItemBlock = (kind: CourseItemKind): SectionBlock => {
  const type = COURSE_ITEM_BLOCK_TYPES[kind];
  return {
    id: `blk-${kind}`,
    type,
    title: getDefaultBlockTitle(type),
    text: '',
    faqs: type === 'FAQ' ? [{ id: newFaqId(), question: '', answer: '' }] : undefined,
  };
};

// Fill the form state from the loaded course hierarchy (new section, or the module being edited).
// A new course-level item (Objectives / Summary / FAQ from the course page) opens with just that block.
const applyCourseHierarchy = (
  data: CourseHierarchy,
  moduleId: unknown,
  setters: HierarchySetters,
  courseItem: CourseItemKind | null = null,
  newParentId: string | null = null
) => {
  setters.setCourse(data);
  const rawModules = data.modules || [];
  setters.placement.current = null;

  // "Add sub-section" under a section: a new sub-module after the section's existing sub-sections
  const newParent = newParentId ? rawModules.find((m: any) => m.moduleId === newParentId) : null;
  if (newParent && !findTargetModule(rawModules, moduleId)) {
    const siblings = newParent.submodules || [];
    setters.placement.current = { parentId: newParent.moduleId, ordering: siblings.length + 1 };
    setters.setSectionPrefix(subSectionPrefix(sectionNumberOf(data, newParent.moduleId), siblings.length));
    setters.setTitle('');
    setters.setDuration('');
    return;
  }
  if (courseItem && !findTargetModule(rawModules, moduleId)) {
    setters.setBlocks([courseItemBlock(courseItem)]);
    setters.setTitle(COURSE_ITEM_SECTION_TITLES[courseItem]);
    setters.setDuration('');
    setters.setSectionPrefix(`1.${rawModules.length + 1}`);
    return;
  }

  // If hierarchy modules is empty (e.g. modules: []), show ONLY ONE block default
  if (rawModules.length === 0) {
    setters.setBlocks([{ id: 'blk-text', type: 'TEXT', title: getDefaultBlockTitle('TEXT'), text: DEFAULT_INTRO_TEXT }]);
    setters.setSectionPrefix('1.1');
    setters.setTitle('');
    setters.setDuration('');
    return;
  }

  // If hierarchy has data, show blocks as per their type
  const targetModule = findTargetModule(rawModules, moduleId);
  if (!targetModule) {
    // New Section under existing course: compute next section index
    setters.setSectionPrefix(`1.${rawModules.length + 1}`);
    return;
  }
  const editState = getEditModuleState(targetModule);
  setters.setTitle(editState.title);
  setters.setDuration(editState.duration);
  setters.setSectionPrefix(editState.sectionPrefix);
  // Editing a sub-section: it keeps its section and its place there
  const parent = targetModule.parentId ? rawModules.find((m: any) => m.moduleId === targetModule.parentId) : null;
  if (parent) {
    const index = (parent.submodules || []).findIndex((s: any) => s.moduleId === targetModule.moduleId);
    setters.placement.current = { parentId: parent.moduleId, ordering: targetModule.ordering || index + 1 };
    setters.setSectionPrefix(subSectionPrefix(sectionNumberOf(data, parent.moduleId), Math.max(index, 0)));
  }
  setters.attachedLessonIds.current = editState.lessonIds;
  if (editState.blocks.length > 0) {
    setters.setBlocks(editState.blocks);
  }
};

interface LibrarySetters {
  setMediaLoading: (loading: boolean) => void;
  setLibraryVideos: (items: ContentMediaItem[]) => void;
  setLibraryPdfs: (items: ContentMediaItem[]) => void;
}

// Load Video and PDF lessons from the Aspire LMS Lessons API
// curl 'https://middleware-qa.aspireleaders.org/lms-service/v1/lessons?status=published&offset=0&limit=20'
const loadLibraryLessons = async (setters: LibrarySetters) => {
  try {
    setters.setMediaLoading(true);
    const res = await getLmsLessons({ status: 'published', offset: 0, limit: 100 });
    const lessons = res.lessons || [];
    if (lessons.length === 0) return;

    // Filter videos and PDFs from API
    const apiVideos: ContentMediaItem[] = lessons.filter((l) => isVideoLesson(l)).map(toVideoMediaItem);
    const apiPdfs: ContentMediaItem[] = lessons.filter((l) => isPdfLesson(l)).map(toPdfMediaItem);

    if (apiVideos.length > 0) {
      setters.setLibraryVideos(mergeWithFallback(apiVideos, FALLBACK_VIDEOS));
    }

    if (apiPdfs.length > 0) {
      setters.setLibraryPdfs(mergeWithFallback(apiPdfs, FALLBACK_PDFS));
    }
  } catch (err) {
    console.error('Failed to load lessons from API:', err);
  } finally {
    setters.setMediaLoading(false);
  }
};

const filterMediaItems = (list: ContentMediaItem[], query: string): ContentMediaItem[] => {
  if (!query.trim()) return list;
  const q = query.toLowerCase();
  return list.filter((item) => item.title.toLowerCase().includes(q));
};

const ADD_MEDIA_TO_BLOCKS: Record<
  MediaTab,
  (prev: SectionBlock[], selected: ContentMediaItem[], targetBlockId: string | null, stamp: number) => SectionBlock[]
> = {
  videos: addVideosToBlocks,
  pdfs: addPdfsToBlocks,
};

// Block types that open the media picker instead of adding a text block
const MEDIA_TAB_FOR_BLOCK_TYPE: Partial<Record<SectionBlockType, MediaTab>> = {
  'VIDEO WATCH': 'videos',
  PDF: 'pdfs',
};

// Swap a block with its neighbour; null when the move is out of range
const moveBlock = (blocks: SectionBlock[], index: number, direction: 'up' | 'down'): SectionBlock[] | null => {
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= blocks.length) return null;
  const newBlocks = [...blocks];
  const temp = newBlocks[index];
  newBlocks[index] = newBlocks[targetIndex];
  newBlocks[targetIndex] = temp;
  return newBlocks;
};

interface SaveContext {
  courseId: string;
  title: string;
  sectionPrefix: string;
  blocks: SectionBlock[];
  course: CourseHierarchy | null;
  editingModuleId: string;
  attachedLessonIds: Set<string>;
  /** Set for a sub-section: it is saved under this section with this ordering */
  placement: SubSectionPlacement | null;
  notify: (severity: 'success' | 'error' | 'info', message: string) => void;
  redirect: (delayMs: number) => void;
  /** After the module and its lessons are saved (course-level item and section order bookkeeping) */
  afterSave?: (moduleId: string) => Promise<void>;
}

// Editing updates the module (PATCH); a new section creates it (POST). Draft and publish use the same call.
const createOrUpdateModule = async (
  ctx: SaveContext,
  status: 'draft' | 'published',
  effectiveTitle: string,
  descHtml: string,
  ordering: number
): Promise<string> => {
  // The LMS has no "draft" status for modules; unsaved-for-learners modules are "unpublished"
  const apiStatus = status === 'draft' ? 'unpublished' : status;
  if (ctx.editingModuleId) {
    await updateModule(ctx.editingModuleId, {
      title: effectiveTitle,
      description: descHtml,
      ordering: ctx.placement ? ctx.placement.ordering : ordering,
      status: apiStatus,
    });
    return ctx.editingModuleId;
  }

  // Generate clean alias matching title (preserving user-specified slugs or suffixing if generic)
  const payload: CreateModulePayload = {
    title: effectiveTitle,
    alias: buildAlias(effectiveTitle),
    courseId: ctx.courseId,
    description: descHtml,
    image: '/uploads/module/default.png',
    ordering: ctx.placement ? ctx.placement.ordering : ordering,
    ...(ctx.placement ? { parentId: ctx.placement.parentId } : {}),
    status: apiStatus, // 'unpublished' when user clicks Save, 'published' when user clicks Publish changes
    ...getModuleDates(),
  };
  const res = await createModule(payload);
  const moduleId = res?.result?.moduleId;
  // Without an LMS id the module cannot be edited or have lessons linked, so treat it as a failed save
  if (!moduleId) throw new Error('Failed to create section: no module id returned.');
  return moduleId;
};

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const isBlankHtml = (html: string): boolean => !stripHtmlTags(html).replace(/&nbsp;/g, ' ').trim();

/** FAQ pairs that have a question, as saved in params.faqs */
const toSavedFaqs = (faqs: FaqItem[] = []) =>
  faqs
    .filter((f) => f.question.trim())
    .map((f) => ({ question: f.question.trim(), answer: isBlankHtml(f.answer) ? '' : toLessonHtml(f.answer) }));

/** HTML rendering of an FAQ block, saved as the lesson description (for clients that do not read params.faqs) */
const faqsToHtml = (faqs: Array<{ question: string; answer: string }>): string =>
  faqs.map((f) => `<h4>${escapeHtml(f.question)}</h4>${f.answer || ''}`).join('');

/** The title a block is saved under: the admin's title, else the default for its type */
const getBlockSaveTitle = (block: SectionBlock): string => block.title?.trim() || getDefaultBlockTitle(block.type);

/** Why the blocks cannot be saved yet (i18n key), or null */
const getBlocksValidationKey = (blocks: SectionBlock[]): string | null => {
  if (blocks.some((b) => b.type === 'IMAGE' && typeof b.uploadProgress === 'number')) {
    return 'SECTION_BLOCKS.IMAGE_UPLOAD_PENDING';
  }
  if (blocks.some((b) => b.type === 'IMAGE' && !b.mediaUrl)) return 'SECTION_BLOCKS.IMAGE_MISSING';
  if (blocks.some((b) => b.type === 'ASSESSMENT' && !b.testId)) return 'SECTION_BLOCKS.ASSESSMENT_MISSING';
  return null;
};

/**
 * Saves the blocks as the lessons of the module, in block order (ordering = position + 1):
 * a text block (Intro, Hook, Concept, Analysis, Objectives, Summary, FAQ, Text) becomes a text lesson, an Image block
 * an image lesson and an Assessment block a test lesson (POST /lessons, or PATCH when the block already is one);
 * a video or PDF block is linked to the module and given its position, and a lesson whose block was removed is
 * unlinked from the module. Returns how many lessons could not be saved.
 */
const syncBlocksToModule = async (
  ctx: SaveContext,
  moduleId: string,
  status: 'draft' | 'published'
): Promise<number> => {
  const apiStatus: 'unpublished' | 'published' = status === 'draft' ? 'unpublished' : 'published';
  const link = { courseId: ctx.courseId, moduleId };
  let position = 0;
  const tasks: Array<() => Promise<unknown>> = [];

  ctx.blocks.forEach((block) => {
    const title = getBlockSaveTitle(block);
    const lessonId = block.lessonId;

    const subFormat = TEXT_BLOCK_SUBFORMATS[block.type];
    if (subFormat) {
      const ordering = ++position;
      const faqs = block.type === 'FAQ' ? toSavedFaqs(block.faqs) : undefined;
      const description = faqs ? faqsToHtml(faqs) : toLessonHtml(block.text || '');
      const params = faqs ? { faqs } : undefined;
      const fields = { ...link, title, description, ordering, status: apiStatus, ...(params ? { params } : {}) };
      tasks.push(() =>
        lessonId ? updateLmsLesson(lessonId, fields) : createTextLesson({ ...fields, subFormat })
      );
      return;
    }

    if (block.type === 'IMAGE') {
      const ordering = ++position;
      const caption = block.text && !isBlankHtml(block.text) ? toLessonHtml(block.text) : '';
      const fields = {
        ...link,
        title,
        description: caption,
        ordering,
        status: apiStatus,
        mediaContentSource: block.mediaUrl || '',
        params: { alt: block.alt?.trim() || '' },
      };
      tasks.push(() =>
        lessonId
          ? updateLmsLesson(lessonId, { ...fields, mediaContentSubFormat: 'image' })
          : createImageLesson(fields)
      );
      return;
    }

    if (block.type === 'ASSESSMENT') {
      const ordering = ++position;
      const testId = block.testId || '';
      // Same lesson as the course page's assessment section creates (format test, subformat assessment), here
      // inside this section at this position
      tasks.push(() =>
        lessonId
          ? updateLmsLesson(lessonId, { ...link, title, ordering, status: apiStatus, mediaContentSource: testId })
          : createTestLesson({
              ...link,
              title,
              description: block.testDescription || undefined,
              ordering,
              status: apiStatus,
              mediaContentSource: testId,
            })
      );
      return;
    }

    if (block.type === 'VIDEO WATCH') {
      (block.videos || []).forEach((video) => {
        if (!video.lessonId) return;
        const ordering = ++position;
        const videoTitle = video.title?.trim();
        tasks.push(() =>
          updateLmsLesson(video.lessonId as string, { ...link, ordering, ...(videoTitle ? { title: videoTitle } : {}) })
        );
      });
      return;
    }

    // PDF picked from the library: linked to the module under the block title
    if (!lessonId) return;
    const ordering = ++position;
    const pdfTitle = block.title?.trim();
    tasks.push(() => updateLmsLesson(lessonId, { ...link, ordering, ...(pdfTitle ? { title: pdfTitle } : {}) }));
  });

  const results = await Promise.allSettled(tasks.map((task) => task()));
  const failed = results.filter((r) => r.status === 'rejected').length;

  // Blocks removed in the editor: take their lessons out of the module (best effort, not counted as a failure)
  const kept = new Set(collectBlockLessonIds(ctx.blocks));
  const removed = Array.from(ctx.attachedLessonIds).filter((lessonId) => !kept.has(lessonId));
  await Promise.allSettled(removed.map((lessonId) => updateLmsLesson(lessonId, { courseId: ctx.courseId, moduleId: null })));
  return failed;
};

// API Integration: Save section / module via POST /lms-service/v1/modules
const saveSection = async (ctx: SaveContext, status: 'draft' | 'published') => {
  const { courseId, blocks, course } = ctx;
  const effectiveTitle = ctx.title.trim() || `${ctx.sectionPrefix} Section`;
  try {
    // The blocks are saved as lessons, so the module description is only its title
    const descHtml = `<p>${effectiveTitle}</p>`;

    // Compute numeric ordering from section prefix (e.g. "1.2" -> 2)
    const ordering = computeOrdering(ctx.sectionPrefix, course?.modules?.length || 0);

    const moduleId = await createOrUpdateModule(ctx, status, effectiveTitle, descHtml, ordering);
    const failedAttach = await syncBlocksToModule(ctx, moduleId, status);
    if (ctx.afterSave) {
      try {
        await ctx.afterSave(moduleId);
      } catch (err) {
        // The section itself is saved; only its place among the course-level items may be off until the course
        // page reorders it
        console.error('Failed to update the course-level items after saving the section:', err);
      }
    }

    // Persist module to localStorage so it is immediately visible in Course Details page; a sub-section is
    // shown inside its section instead, so it is never kept as a top-level section here
    if (!ctx.placement) saveModuleLocally(
      courseId,
      {
        moduleId,
        identifier: moduleId,
        name: effectiveTitle,
        title: effectiveTitle,
        description: descHtml,
        ordering,
        status,
        children: buildLocalChildren(blocks, status),
      },
      () => {
        // ignore localStorage error
      }
    );

    ctx.notify(failedAttach > 0 ? 'error' : 'success', getSaveSuccessMessage(effectiveTitle, status, failedAttach));
    ctx.redirect(1200);
  } catch (err: any) {
    console.error('Error in handleSave:', err);

  ctx.notify('error', getSaveErrorMessage(err));
  }
};

type OpenMediaDialog = (tab: MediaTab, blockId?: string) => void;

interface MediaListItemProps {
  item: ContentMediaItem;
  isChecked: boolean;
  isLast: boolean;
  onToggle: (id: string) => void;
}

const MediaListItem = ({ item, isChecked, isLast, onToggle }: MediaListItemProps) => (
  <Box
    key={item.id}
    component="label"
    onClick={() => onToggle(item.id)}
    sx={{
      display: 'flex',
      gap: 1.5,
      alignItems: 'center',
      padding: '10px 14px',
      borderBottom: isLast ? 'none' : '1px solid #ECEAE5',
      fontSize: '14px',
      backgroundColor: isChecked ? '#FAF9F6' : '#FFFFFF',
      cursor: 'pointer',
      userSelect: 'none',
      transition: 'background-color 0.1s ease',
      '&:hover': {
        backgroundColor: isChecked ? '#F5F4EE' : '#F9F9F8',
      },
    }}
  >
    <Checkbox
      checked={isChecked}
      size="small"
      sx={{
        p: 0,
        color: '#BDB9B1',
        '&.Mui-checked': {
          color: '#4F46E5', // Distinct purple/blue as in the prototype screenshot
        },
      }}
    />
    <Typography
      component="span"
      sx={{
        flexGrow: 1,
        fontSize: '14px',
        color: '#1F1E1C',
        fontWeight: isChecked ? 500 : 400,
      }}
    >
      {item.title}
    </Typography>
    <Typography
      component="span"
      sx={{
        fontSize: '12px',
        color: '#6B6862',
        whiteSpace: 'nowrap',
      }}
    >
      {item.duration || '[—]'}
    </Typography>
  </Box>
);

interface MediaPickerDialogProps {
  title: string;
  sectionPrefix: string;
  mediaDialogOpen: boolean;
  setMediaDialogOpen: (open: boolean) => void;
  mediaActiveTab: MediaTab;
  setMediaActiveTab: (tab: MediaTab) => void;
  mediaSearchQuery: string;
  setMediaSearchQuery: (query: string) => void;
  selectedMediaIds: string[];
  setSelectedMediaIds: (ids: string[]) => void;
  libraryVideos: ContentMediaItem[];
  libraryPdfs: ContentMediaItem[];
  mediaLoading: boolean;
  handleToggleMediaSelect: (id: string) => void;
  displayedItems: ContentMediaItem[];
  handleAddSelectedMedia: () => void;
  selectedCount: number;
  /** "+ Create new video / PDF": opens the create form over the section editor */
  onQuickCreate: (tab: MediaTab) => void;
}

const MediaPickerDialog = ({
  title,
  sectionPrefix,
  mediaDialogOpen,
  setMediaDialogOpen,
  mediaActiveTab,
  setMediaActiveTab,
  mediaSearchQuery,
  setMediaSearchQuery,
  selectedMediaIds,
  setSelectedMediaIds,
  libraryVideos,
  libraryPdfs,
  mediaLoading,
  handleToggleMediaSelect,
  displayedItems,
  handleAddSelectedMedia,
  selectedCount,
  onQuickCreate,
}: MediaPickerDialogProps) => (
  <Dialog
    open={mediaDialogOpen}
    onClose={() => setMediaDialogOpen(false)}
    maxWidth={false}
    PaperProps={{
      sx: {
        width: 720,
        maxWidth: 'calc(100vw - 32px)',
        borderRadius: '10px',
        boxShadow: '0 20px 48px rgba(31,30,28,0.25)',
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
        m: 2,
      },
    }}
    slotProps={{
      backdrop: {
        sx: { backgroundColor: 'rgba(31,30,28,0.45)' },
      },
    }}
  >
    {/* Dialog Header */}
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '22px 24px 0',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2 }}>
        <Typography
          component="h2"
          sx={{ margin: 0, fontSize: '19px', fontWeight: 600, color: '#1F1E1C' }}
        >
          Add {MEDIA_TAB_TITLES[mediaActiveTab]} to {sectionPrefix} {title || 'Section'}
        </Typography>
        {mediaLoading && (
          <CircularProgress size={16} sx={{ color: '#1F1E1C', ml: 0.5 }} />
        )}
        <Box
          component="span"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            font: "500 11px/1 'IBM Plex Mono', monospace",
            color: '#4B4843',
            backgroundColor: '#FFFFFF',
            border: '1px dashed #8A867F',
            borderRadius: '4px',
            padding: '3px 6px',
            whiteSpace: 'nowrap',
          }}
        >
          LMS LESSONS
        </Box>
      </Box>

      <IconButton
        aria-label="Close"
        onClick={() => setMediaDialogOpen(false)}
        sx={{
          width: 32,
          height: 32,
          color: '#3D3B37',
          p: 0,
          '&:hover': { backgroundColor: '#F3F4F6' },
        }}
      >
        <CloseIcon sx={{ fontSize: 18 }} />
      </IconButton>
    </Box>

    {/* Tab List & Action Buttons Row */}
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-end',
        padding: '12px 24px 0',
        borderBottom: '1px solid #ECEAE5',
      }}
    >
      {/* Tabs */}
      <Box role="tablist" aria-label="Content type" sx={{ display: 'flex', gap: 0.5 }}>
        <Button
          role="tab"
          aria-selected={mediaActiveTab === 'videos'}
          onClick={() => {
            setMediaActiveTab('videos');
            setSelectedMediaIds([]);
          }}
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            height: 40,
            padding: '0 14px',
            border: 'none',
            borderBottom: mediaActiveTab === 'videos' ? '2px solid #1F1E1C' : '2px solid transparent',
            borderRadius: 0,
            backgroundColor: 'transparent',
            fontFamily: "'IBM Plex Sans', sans-serif",
            fontSize: '14px',
            fontWeight: 500,
            color: mediaActiveTab === 'videos' ? '#1F1E1C' : '#6B6862',
            textTransform: 'none',
            '&:hover': {
              backgroundColor: 'transparent',
              color: '#1F1E1C',
            },
          }}
        >
          Videos ({libraryVideos.length})
        </Button>
        <Button
          role="tab"
          aria-selected={mediaActiveTab === 'pdfs'}
          onClick={() => {
            setMediaActiveTab('pdfs');
            setSelectedMediaIds([]);
          }}
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            height: 40,
            padding: '0 14px',
            border: 'none',
            borderBottom: mediaActiveTab === 'pdfs' ? '2px solid #1F1E1C' : '2px solid transparent',
            borderRadius: 0,
            backgroundColor: 'transparent',
            fontFamily: "'IBM Plex Sans', sans-serif",
            fontSize: '14px',
            fontWeight: 500,
            color: mediaActiveTab === 'pdfs' ? '#1F1E1C' : '#6B6862',
            textTransform: 'none',
            '&:hover': {
              backgroundColor: 'transparent',
              color: '#1F1E1C',
            },
          }}
        >
          PDFs ({libraryPdfs.length})
        </Button>
      </Box>

      {/* Quick Create Buttons on Right */}
      <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
        <QuickCreateButton onClick={() => onQuickCreate('videos')} label="+ Create new video" />
        <QuickCreateButton onClick={() => onQuickCreate('pdfs')} label="+ Create new PDF" />
      </Box>
    </Box>

    {/* Content Body: Search input + Checkbox List */}
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, padding: '16px 24px' }}>
      <TextField
        id="scr-pickmedia-pm-q"
        fullWidth
        size="small"
        placeholder={MEDIA_SEARCH_PLACEHOLDERS[mediaActiveTab]}
        value={mediaSearchQuery}
        onChange={(e) => setMediaSearchQuery(e.target.value)}
        sx={{
          '& .MuiOutlinedInput-root': {
            height: 40,
            borderRadius: '6px',
            backgroundColor: '#FFFFFF',
            fontSize: '14px',
            color: '#1F1E1C',
            '& fieldset': { borderColor: '#BDB9B1' },
            '&:hover fieldset': { borderColor: '#1F1E1C' },
            '&.Mui-focused fieldset': { borderColor: '#1F1E1C' },
          },
        }}
      />

      {/* List Box Container */}
      <Box
        sx={{
          border: '1px solid #D6D3CC',
          borderRadius: '8px',
          overflow: 'hidden',
          maxHeight: 280,
          overflowY: 'auto',
        }}
      >
        {displayedItems.length === 0 ? (
          <Box sx={{ p: 3, textAlign: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '14px' }}>
              No matching {mediaActiveTab} found in the content library.
            </Typography>
          </Box>
        ) : (
          displayedItems.map((item, idx) => (
            <MediaListItem
              key={item.id}
              item={item}
              isChecked={selectedMediaIds.includes(item.id)}
              isLast={idx === displayedItems.length - 1}
              onToggle={handleToggleMediaSelect}
            />
          ))
        )}
      </Box>

      {/* Hint Line */}
      <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
        Selected: {selectedCount} · added to the {MEDIA_TAB_BLOCK_NAMES[mediaActiveTab]} block in this order
      </Typography>
    </Box>

    {/* Dialog Footer Actions */}
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'flex-end',
        gap: 1.2,
        padding: '16px 24px',
        borderTop: '1px solid #ECEAE5',
      }}
    >
      <Button
        variant="outlined"
        onClick={() => setMediaDialogOpen(false)}
        sx={{
          height: 38,
          padding: '0 16px',
          borderRadius: '6px',
          borderColor: '#BDB9B1',
          color: '#1F1E1C',
          fontSize: '14px',
          fontWeight: 500,
          textTransform: 'none',
          backgroundColor: '#FFFFFF',
          '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
        }}
      >
        Cancel
      </Button>

      <Button
        variant="contained"
        disabled={selectedCount === 0}
        onClick={handleAddSelectedMedia}
        sx={{
          height: 38,
          padding: '0 18px',
          borderRadius: '6px',
          backgroundColor: '#1F1E1C',
          color: '#FFFFFF',
          fontSize: '14px',
          fontWeight: 500,
          textTransform: 'none',
          boxShadow: 'none',
          '&:hover': { backgroundColor: '#000000', boxShadow: 'none' },
          '&.Mui-disabled': {
            backgroundColor: '#D6D3CC',
            color: '#8A867F',
          },
        }}
      >
        {getAddMediaLabel(mediaActiveTab, selectedCount)}
      </Button>
    </Box>
  </Dialog>
);

interface SectionSidebarProps {
  course: CourseHierarchy | null;
  courseId: string;
  title: string;
  setTitle: (value: string) => void;
  duration: string;
  setDuration: (value: string) => void;
  sectionPrefix: string;
  courseDisplayName: string;
  language: string;
}

const SectionSidebar = ({
  course,
  courseId,
  title,
  setTitle,
  duration,
  setDuration,
  sectionPrefix,
  courseDisplayName,
  language,
}: SectionSidebarProps) => (
  <Grid item xs={12} md={4}>
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Card 1: Section Details */}
      <Paper
        elevation={0}
        sx={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #D6D3CC',
          borderRadius: '10px',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ p: '14px 20px', borderBottom: '1px solid #ECEAE5' }}>
          <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
            Section details
          </Typography>
        </Box>

        <Box sx={{ p: '16px 20px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {/* Title */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
            <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C' }}>
              Title<span style={{ color: "#D92D20" }}> *</span>
            </Typography>
            <TextField
              size="small"
              fullWidth
              placeholder="e.g. Budgeting"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              sx={{
                '& .MuiOutlinedInput-root': {
                  height: 40,
                  backgroundColor: '#FFFFFF',
                  '& fieldset': { borderColor: '#BDB9B1' },
                  '&:hover fieldset': { borderColor: '#1F1E1C' },
                },
              }}
            />
          </Box>

          {/* Duration */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
            <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C' }}>
              Duration (min)
            </Typography>
            <TextField
              size="small"
              fullWidth
              placeholder="e.g. 21"
              value={duration}
              onChange={(e) => setDuration(sanitizeMinutes(e.target.value))}
              inputProps={{ inputMode: 'numeric', maxLength: MINUTES_MAX_DIGITS }}
              error={!isValidMinutes(duration)}
              helperText={isValidMinutes(duration) ? undefined : MINUTES_ERROR}
              sx={{
                '& .MuiOutlinedInput-root': {
                  height: 40,
                  backgroundColor: '#FFFFFF',
                  '& fieldset': { borderColor: '#BDB9B1' },
                  '&:hover fieldset': { borderColor: '#1F1E1C' },
                },
              }}
            />
            {isValidMinutes(duration) && (
              <Typography variant="caption" sx={{ color: '#6B6862', fontSize: '12px' }}>
                Estimated completion duration
              </Typography>
            )}
          </Box>

          {/* Course Name */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
            <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C' }}>
              Course
            </Typography>
            <TextField
              size="small"
              fullWidth
              disabled
              value={getCourseLabel(course)}
              sx={{
                '& .MuiOutlinedInput-root': {
                  height: 40,
                  backgroundColor: '#F9F9F8',
                  color: '#1F1E1C',
                  fontWeight: 500,
                  '& fieldset': { borderColor: '#D6D3CC' },
                },
              }}
            />
            <Typography variant="caption" sx={{ color: '#6B6862', fontSize: '12px' }}>
              Position set to {sectionPrefix} · Ordering {sectionPrefix.split('.')[1] || '1'}
            </Typography>
          </Box>
        </Box>
      </Paper>

      {/* Card 2: Real Details of Selected Course */}
      <Paper
        elevation={0}
        sx={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #D6D3CC',
          borderRadius: '10px',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            p: '14px 20px',
            borderBottom: '1px solid #ECEAE5',
          }}
        >
          <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
            Course details
          </Typography>
          <Chip
            label={course?.status || 'unpublished'}
            size="small"
            sx={{
              fontFamily: 'monospace',
              fontWeight: 600,
              fontSize: '11px',
              height: 20,
              backgroundColor: course?.status === 'published' ? '#DCFCE7' : '#FEF3C7',
              color: course?.status === 'published' ? '#14532D' : '#92400E',
              borderRadius: '4px',
              textTransform: 'capitalize',
            }}
          />
        </Box>

        <Box sx={{ p: '14px 20px', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Course Title:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontWeight: 600, fontSize: '13px' }}>
              {courseDisplayName}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Alias / Code:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontFamily: 'monospace', fontSize: '12px' }}>
              {course?.alias || course?.courseCode || '—'}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Language:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontWeight: 500, fontSize: '13px' }}>
              {language}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Existing Modules:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontWeight: 600, fontSize: '13px' }}>
              {course?.modules?.length ?? 0}
            </Typography>
          </Box>

          {course?.description && (
            <Box sx={{ pt: 1, borderTop: '1px solid #ECEAE5' }}>
              <Typography sx={{ color: '#6B6862', fontSize: '12px', mb: 0.3 }}>Description:</Typography>
              <Typography sx={{ color: '#1F1E1C', fontSize: '13px', lineHeight: 1.4 }}>
                {stripHtmlTags(course.description).trim()}
              </Typography>
            </Box>
          )}
        </Box>
      </Paper>

      {/* Card 3: Cohort & Settings */}
      {/* <Paper
        elevation={0}
        sx={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #D6D3CC',
          borderRadius: '10px',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ p: '14px 20px', borderBottom: '1px solid #ECEAE5' }}>
          <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
            Cohort & Settings
          </Typography>
        </Box>

        <Box sx={{ p: '14px 20px', display: 'flex', flexDirection: 'column', gap: 1.2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Cohort:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontFamily: 'monospace', fontSize: '12px' }}>
              {course?.params?.cohortId ? `${course.params.cohortId.slice(0, 13)}...` : 'All Learners'}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Course ID:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontFamily: 'monospace', fontSize: '12px' }}>
              {courseId ? `${courseId.slice(0, 13)}...` : '—'}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography sx={{ color: '#6B6862', fontSize: '13px' }}>Created On:</Typography>
            <Typography sx={{ color: '#1F1E1C', fontSize: '12px' }}>
              {course?.createdAt ? new Date(course.createdAt).toLocaleDateString('en-GB') : '—'}
            </Typography>
          </Box>
        </Box>
      </Paper> */}
    </Box>
  </Grid>
);

interface VideoBlockBodyProps {
  block: SectionBlock;
  handleOpenMediaDialog: OpenMediaDialog;
  handleEditVideoTitle: (blockId: string, video: VideoItem) => void;
  handleRemoveVideo: (blockId: string, videoId: string) => void;
}

const VideoBlockBody = ({ block, handleOpenMediaDialog, handleEditVideoTitle, handleRemoveVideo }: VideoBlockBodyProps) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
    {(block.videos || []).map((video) => (
      <Box
        key={video.id}
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1.5,
          p: '10px 14px',
          border: '1px solid #ECEAE5',
          borderRadius: '8px',
          backgroundColor: '#FFFFFF',
        }}
      >
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <Box
            sx={{
              width: 72,
              height: 42,
              borderRadius: '4px',
              backgroundColor: '#E2DFD8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '11px',
              fontWeight: 600,
              color: '#6B6862',
              letterSpacing: '0.05em',
              gap: 0.5,
            }}
          >
            <PlayCircleOutlineIcon sx={{ fontSize: 14 }} />
            VIDEO
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.3 }}>
            <Typography sx={{ fontSize: '14px', fontWeight: 500, color: '#1F1E1C' }}>
              {video.title}
            </Typography>
            <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
              {video.duration || 'YouTube link'}
            </Typography>
          </Box>
        </Box>

        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
          <Tooltip title="Edit video title">
            <IconButton
              size="small"
              onClick={() => handleEditVideoTitle(block.id, video)}
              sx={{ color: '#6B6862', '&:hover': { color: '#1F1E1C' } }}
            >
              <EditOutlinedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Remove video">
            <IconButton
              size="small"
              onClick={() => handleRemoveVideo(block.id, video.id)}
              sx={{ color: '#9F1239', '&:hover': { backgroundColor: '#FEE2E2' } }}
            >
              <RemoveCircleOutlineIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>
    ))}

    <Button
      variant="outlined"
      size="small"
      onClick={() => handleOpenMediaDialog('videos', block.id)}
      sx={{
        alignSelf: 'flex-start',
        borderColor: '#BDB9B1',
        color: '#1F1E1C',
        backgroundColor: '#FFFFFF',
        textTransform: 'none',
        fontSize: '13px',
        fontWeight: 500,
        borderRadius: '6px',
        py: 0.5,
        px: 1.5,
        mt: 0.5,
        '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
      }}
    >
      + Add video
    </Button>
  </Box>
);

interface PdfBlockBodyProps {
  block: SectionBlock;
  handleOpenMediaDialog: OpenMediaDialog;
  handleUpdateBlockText: (blockId: string, newText: string) => void;
}

const PdfBlockBody = ({ block, handleOpenMediaDialog, handleUpdateBlockText }: PdfBlockBodyProps) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 1.5,
        p: '12px 14px',
        border: '1px solid #ECEAE5',
        borderRadius: '8px',
        backgroundColor: '#FFFFFF',
      }}
    >
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
        <Box
          sx={{
            width: 50,
            height: 44,
            borderRadius: '4px',
            backgroundColor: '#FEE2E2',
            color: '#991B1B',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <PictureAsPdfOutlinedIcon sx={{ fontSize: 24 }} />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.3 }}>
          <Typography sx={{ fontSize: '14px', fontWeight: 600, color: '#1F1E1C' }}>
            {block.mediaName || 'PDF Document Guide'}
          </Typography>
          <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
            {block.mediaUrl ? (
              <a
                href={block.mediaUrl}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#E6873C', textDecoration: 'none', fontWeight: 500 }}
              >
                View attached PDF
              </a>
            ) : (
              'PDF attached to lesson'
            )}
          </Typography>
        </Box>
      </Box>

      <Button
        variant="outlined"
        size="small"
        onClick={() => handleOpenMediaDialog('pdfs', block.id)}
        sx={{
          borderColor: '#BDB9B1',
          color: '#1F1E1C',
          fontSize: '12px',
          textTransform: 'none',
          borderRadius: '6px',
          '&:hover': { borderColor: '#1F1E1C' },
        }}
      >
        Change PDF
      </Button>
    </Box>

    <BlockNoteField
      placeholder="Optional notes, instructions, or reading tasks for this PDF..."
      value={block.text || ''}
      onChange={(text) => handleUpdateBlockText(block.id, text)}
    />
  </Box>
);

const SMALL_ACTION_BUTTON_SX = {
  borderColor: '#BDB9B1',
  color: '#1F1E1C',
  fontSize: '12px',
  textTransform: 'none',
  borderRadius: '6px',
  backgroundColor: '#FFFFFF',
  whiteSpace: 'nowrap',
  '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
} as const;

const SMALL_ICON_BUTTON_SX = {
  width: 26,
  height: 26,
  borderRadius: '6px',
  border: '1px solid #D6D3CC',
  color: '#3D3B37',
  p: 0,
  '&.Mui-disabled': { opacity: 0.3 },
} as const;

type UpdateBlock = (blockId: string, patch: Partial<SectionBlock>) => void;

/** Why an image was not uploaded: an i18n key (client-side checks) or the server's message */
type ImageUploadError = { key: string } | { message: string };
type HandleImageFile = (blockId: string, file: File) => Promise<ImageUploadError | null>;

interface ImageBlockBodyProps {
  block: SectionBlock;
  /** Checks and uploads the file; resolves to the error, or null when the image was uploaded */
  handleImageFile: HandleImageFile;
  handleUpdateBlock: UpdateBlock;
}

// Image block: upload (JPEG / PNG / WebP / GIF, up to 10 MB), preview, alt text and a rich-text caption
const ImageBlockBody = ({ block, handleImageFile, handleUpdateBlock }: ImageBlockBodyProps) => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<ImageUploadError | null>(null);
  const uploading = typeof block.uploadProgress === 'number';
  const previewUrl = block.mediaUrl ? resolveMediaUrl(block.mediaUrl) : '';

  const handlePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploadError(await handleImageFile(block.id, file));
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_UPLOAD_TYPES.join(',')}
        hidden
        onChange={handlePick}
      />
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1.5,
          p: '12px 14px',
          border: '1px solid #ECEAE5',
          borderRadius: '8px',
          backgroundColor: '#FFFFFF',
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', minWidth: 0 }}>
          {previewUrl ? (
            <Box
              component="img"
              src={previewUrl}
              alt={block.alt || block.title || ''}
              sx={{ width: 120, height: 80, borderRadius: '4px', objectFit: 'cover', border: '1px solid #ECEAE5' }}
            />
          ) : (
            <Box
              sx={{
                width: 120,
                height: 80,
                borderRadius: '4px',
                backgroundColor: '#E0F2FE',
                color: '#075985',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ImageIcon sx={{ fontSize: 28 }} />
            </Box>
          )}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.3, minWidth: 0 }}>
            <Typography sx={{ fontSize: '14px', fontWeight: 600, color: '#1F1E1C', wordBreak: 'break-all' }}>
              {block.mediaName || (block.mediaUrl ? block.title : t('SECTION_BLOCKS.IMAGE_NONE'))}
            </Typography>
            <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
              {uploading
                ? t('SECTION_BLOCKS.IMAGE_UPLOADING', { percent: block.uploadProgress })
                : t('SECTION_BLOCKS.IMAGE_HINT')}
            </Typography>
          </Box>
        </Box>

        <Button
          variant="outlined"
          size="small"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          sx={SMALL_ACTION_BUTTON_SX}
        >
          {uploading && <CircularProgress size={14} sx={{ mr: 1, color: '#1F1E1C' }} />}
          {block.mediaUrl ? t('SECTION_BLOCKS.IMAGE_REPLACE') : t('SECTION_BLOCKS.IMAGE_UPLOAD')}
        </Button>
        {uploading && (
          <LinearProgress variant="determinate" value={block.uploadProgress ?? 0} sx={{ width: '100%', borderRadius: 2 }} />
        )}
      </Box>

      {uploadError && (
        <Alert severity="error" onClose={() => setUploadError(null)} sx={{ py: 0 }}>
          {'key' in uploadError ? t(uploadError.key) : uploadError.message}
        </Alert>
      )}

      <TextField
        size="small"
        fullWidth
        label={t('SECTION_BLOCKS.IMAGE_ALT_LABEL')}
        placeholder={t('SECTION_BLOCKS.IMAGE_ALT_PLACEHOLDER')}
        value={block.alt || ''}
        onChange={(e) => handleUpdateBlock(block.id, { alt: e.target.value })}
      />
      <RichTextField
        key={`${block.id}-caption`}
        placeholder={t('SECTION_BLOCKS.IMAGE_CAPTION_PLACEHOLDER')}
        value={block.text || ''}
        onChange={(html) => handleUpdateBlock(block.id, { text: html })}
        minHeight={64}
      />
    </Box>
  );
};

interface TextBlockBodyProps {
  block: SectionBlock;
  handleUpdateBlockText: (blockId: string, newText: string) => void;
}

// Intro, Hook, Concept, Analysis, Objectives, Summary and Text blocks: one rich-text editor (HTML)
const TextBlockBody = ({ block, handleUpdateBlockText }: TextBlockBodyProps) => {
  const { t } = useTranslation();
  return (
    <RichTextField
      key={`${block.id}-text`}
      placeholder={getPlaceholder(block.type, t)}
      value={block.text || ''}
      onChange={(html) => handleUpdateBlockText(block.id, html)}
    />
  );
};

interface FaqBlockBodyProps {
  block: SectionBlock;
  handleUpdateBlock: UpdateBlock;
}

// FAQ block: question / answer pairs (answer is rich text) that can be added, removed and reordered
const FaqBlockBody = ({ block, handleUpdateBlock }: FaqBlockBodyProps) => {
  const { t } = useTranslation();
  const faqs = block.faqs || [];
  const setFaqs = (next: FaqItem[]) => handleUpdateBlock(block.id, { faqs: next });
  const updateFaq = (id: string, patch: Partial<FaqItem>) =>
    setFaqs(faqs.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const moveFaq = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= faqs.length) return;
    const next = [...faqs];
    [next[index], next[target]] = [next[target], next[index]];
    setFaqs(next);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {faqs.length === 0 && (
        <Typography sx={{ fontSize: '13px', color: '#6B6862' }}>{t('SECTION_BLOCKS.FAQ_EMPTY')}</Typography>
      )}
      {faqs.map((faq, index) => (
        <Box
          key={faq.id}
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            p: '12px 14px',
            border: '1px solid #ECEAE5',
            borderRadius: '8px',
            backgroundColor: '#FAF9F6',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography sx={{ fontSize: '12px', fontWeight: 600, color: '#6B6862' }}>
              {t('SECTION_BLOCKS.FAQ_QUESTION_N', { n: index + 1 })}
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              <IconButton
                size="small"
                disabled={index === 0}
                aria-label={t('SECTION_BLOCKS.FAQ_MOVE_UP')}
                onClick={() => moveFaq(index, 'up')}
                sx={SMALL_ICON_BUTTON_SX}
              >
                <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
              </IconButton>
              <IconButton
                size="small"
                disabled={index === faqs.length - 1}
                aria-label={t('SECTION_BLOCKS.FAQ_MOVE_DOWN')}
                onClick={() => moveFaq(index, 'down')}
                sx={SMALL_ICON_BUTTON_SX}
              >
                <KeyboardArrowDownIcon sx={{ fontSize: 16 }} />
              </IconButton>
              <Tooltip title={t('SECTION_BLOCKS.FAQ_REMOVE')}>
                <IconButton
                  size="small"
                  aria-label={t('SECTION_BLOCKS.FAQ_REMOVE')}
                  onClick={() => setFaqs(faqs.filter((f) => f.id !== faq.id))}
                  sx={{ color: '#9F1239', width: 26, height: 26, '&:hover': { backgroundColor: '#FEE2E2' } }}
                >
                  <RemoveCircleOutlineIcon sx={{ fontSize: 17 }} />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
          <TextField
            size="small"
            fullWidth
            placeholder={t('SECTION_BLOCKS.FAQ_QUESTION_PLACEHOLDER')}
            value={faq.question}
            onChange={(e) => updateFaq(faq.id, { question: e.target.value })}
            sx={{ '& .MuiOutlinedInput-root': { backgroundColor: '#FFFFFF' } }}
          />
          <RichTextField
            key={`${faq.id}-answer`}
            placeholder={t('SECTION_BLOCKS.FAQ_ANSWER_PLACEHOLDER')}
            value={faq.answer}
            onChange={(html) => updateFaq(faq.id, { answer: html })}
            minHeight={64}
          />
        </Box>
      ))}
      <Button
        variant="outlined"
        size="small"
        onClick={() => setFaqs([...faqs, { id: newFaqId(), question: '', answer: '' }])}
        sx={{ ...SMALL_ACTION_BUTTON_SX, alignSelf: 'flex-start' }}
      >
        {t('SECTION_BLOCKS.FAQ_ADD')}
      </Button>
    </Box>
  );
};

type AssessmentDialogMode = 'create' | 'pick';

interface AssessmentBlockBodyProps {
  block: SectionBlock;
  handleUpdateBlock: UpdateBlock;
  handleOpenAssessmentDialog: (blockId: string, mode: AssessmentDialogMode) => void;
}

// Assessment block: a new MCQ made in the assessment builder, or an existing assessment
const AssessmentBlockBody = ({ block, handleUpdateBlock, handleOpenAssessmentDialog }: AssessmentBlockBodyProps) => {
  const { t } = useTranslation();

  // A block loaded from a saved lesson only has the test id: read its name and question count
  useEffect(() => {
    if (!block.testId || block.questionCount !== undefined) return undefined;
    let cancelled = false;
    AssessmentService.getTestHierarchy(block.testId)
      .then((res) => {
        if (cancelled) return;
        const root = res?.result?.test ?? res?.result ?? {};
        handleUpdateBlock(block.id, {
          questionCount: readHierarchyQuestions(res).questions.length,
          testTitle: block.testTitle || root.title || root.name || undefined,
        });
      })
      .catch((err) => console.error('Could not read the assessment of the block:', err));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.testId, block.questionCount]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {block.testId ? (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            p: '12px 14px',
            border: '1px solid #ECEAE5',
            borderRadius: '8px',
            backgroundColor: '#FFFFFF',
          }}
        >
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: '4px',
              backgroundColor: '#EDE9FE',
              color: '#5B21B6',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <QuizOutlinedIcon sx={{ fontSize: 22 }} />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.3, minWidth: 0, flexGrow: 1 }}>
            <Typography sx={{ fontSize: '14px', fontWeight: 600, color: '#1F1E1C' }}>
              {block.testTitle || block.title}
            </Typography>
            <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
              {block.questionCount === undefined
                ? t('SECTION_BLOCKS.ASSESSMENT_LOADING')
                : t('SECTION_BLOCKS.ASSESSMENT_QUESTIONS', { count: block.questionCount })}
            </Typography>
          </Box>
          <Tooltip title={t('SECTION_BLOCKS.ASSESSMENT_OPEN')}>
            <IconButton
              size="small"
              component="a"
              href={`/content/assessments/${encodeURIComponent(block.testId)}`}
              target="_blank"
              rel="noreferrer"
              aria-label={t('SECTION_BLOCKS.ASSESSMENT_OPEN')}
              sx={{ color: '#6B6862', '&:hover': { color: '#1F1E1C' } }}
            >
              <OpenInNewIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        </Box>
      ) : (
        <Typography sx={{ fontSize: '13px', color: '#6B6862' }}>{t('SECTION_BLOCKS.ASSESSMENT_EMPTY')}</Typography>
      )}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button
          variant="outlined"
          size="small"
          onClick={() => handleOpenAssessmentDialog(block.id, 'create')}
          sx={SMALL_ACTION_BUTTON_SX}
        >
          {t('SECTION_BLOCKS.ASSESSMENT_CREATE')}
        </Button>
        <Button
          variant="outlined"
          size="small"
          onClick={() => handleOpenAssessmentDialog(block.id, 'pick')}
          sx={SMALL_ACTION_BUTTON_SX}
        >
          {block.testId ? t('SECTION_BLOCKS.ASSESSMENT_CHANGE') : t('SECTION_BLOCKS.ASSESSMENT_PICK')}
        </Button>
      </Box>
    </Box>
  );
};

interface PickedAssessment {
  testId: string;
  title: string;
  description?: string;
  questionCount?: number;
}

interface AssessmentPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (assessment: PickedAssessment) => void;
}

// Search the published assessments (tests) and pick one for an Assessment block
const AssessmentPickerDialog = ({ open, onClose, onSelect }: AssessmentPickerDialogProps) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<PickedAssessment[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      searchContentLibrary({ tab: 'assessments', query, limit: 20, offset: 0 })
        .then((res) => {
          if (cancelled) return;
          setItems(
            res.content.map((c: any) => ({
              testId: c.identifier,
              title: c.title || c.name,
              description: c.description || undefined,
              questionCount: c.questionsCount,
            }))
          );
        })
        .catch((err) => {
          console.error('Failed to search assessments:', err);
          if (!cancelled) setItems([]);
        })
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  useEffect(() => {
    if (open) setSelectedId(null);
  }, [open]);

  const selected = items.find((i) => i.testId === selectedId);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: '10px' } }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', p: '20px 24px 8px' }}>
        <Typography sx={{ fontSize: '18px', fontWeight: 600, color: '#1F1E1C' }}>
          {t('SECTION_BLOCKS.PICK_TITLE')}
        </Typography>
        <IconButton aria-label={t('SECTION_BLOCKS.CANCEL')} onClick={onClose} sx={{ width: 32, height: 32 }}>
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>
      <Box sx={{ p: '8px 24px 16px', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <TextField
          size="small"
          fullWidth
          autoFocus
          placeholder={t('SECTION_BLOCKS.PICK_SEARCH')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Box sx={{ border: '1px solid #D6D3CC', borderRadius: '8px', maxHeight: 320, overflowY: 'auto' }}>
          {loading && (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
              <CircularProgress size={22} />
            </Box>
          )}
          {!loading && items.length === 0 && (
            <Typography sx={{ p: 3, textAlign: 'center', fontSize: '14px', color: '#6B6862' }}>
              {t('SECTION_BLOCKS.PICK_EMPTY')}
            </Typography>
          )}
          {!loading &&
            items.map((item, idx) => (
              <Box
                key={item.testId}
                role="button"
                onClick={() => setSelectedId(item.testId)}
                onDoubleClick={() => onSelect(item)}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 1.5,
                  p: '10px 14px',
                  cursor: 'pointer',
                  borderBottom: idx === items.length - 1 ? 'none' : '1px solid #ECEAE5',
                  backgroundColor: item.testId === selectedId ? '#F5F4EE' : '#FFFFFF',
                  '&:hover': { backgroundColor: '#F9F9F8' },
                }}
              >
                <Typography sx={{ fontSize: '14px', color: '#1F1E1C', fontWeight: item.testId === selectedId ? 600 : 400 }}>
                  {item.title}
                </Typography>
                <Typography sx={{ fontSize: '12px', color: '#6B6862', whiteSpace: 'nowrap' }}>
                  {t('SECTION_BLOCKS.ASSESSMENT_QUESTIONS', { count: item.questionCount ?? 0 })}
                </Typography>
              </Box>
            ))}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.2, p: '16px 24px', borderTop: '1px solid #ECEAE5' }}>
        <Button variant="outlined" onClick={onClose} sx={SMALL_ACTION_BUTTON_SX}>
          {t('SECTION_BLOCKS.CANCEL')}
        </Button>
        <Button
          variant="contained"
          disabled={!selected}
          onClick={() => selected && onSelect(selected)}
          sx={{ textTransform: 'none', backgroundColor: '#1F1E1C', boxShadow: 'none', '&:hover': { backgroundColor: '#000000' } }}
        >
          {t('SECTION_BLOCKS.PICK_SELECT')}
        </Button>
      </Box>
    </Dialog>
  );
};

const BLOCK_TYPE_BUTTONS: Array<[type: SectionBlockType, label: string]> = [
  ['TEXT', 'Text'],
  ['HOOK', 'Hook'],
  ['CONCEPT', 'Concept'],
  ['ANALYSIS', 'Analysis'],
];

// Newer block types, with translated button labels
const MORE_BLOCK_TYPE_BUTTONS: Array<[type: SectionBlockType, labelKey: string]> = [
  ['OBJECTIVES', 'SECTION_BLOCKS.TYPE_OBJECTIVES'],
  ['SUMMARY', 'SECTION_BLOCKS.TYPE_SUMMARY'],
  ['FAQ', 'SECTION_BLOCKS.TYPE_FAQ'],
  ['ASSESSMENT', 'SECTION_BLOCKS.TYPE_ASSESSMENT'],
];

const BlockTypeButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Button
    size="small"
    variant="outlined"
    onClick={onClick}
    sx={{
      height: 28,
      fontSize: '12px',
      borderColor: '#BDB9B1',
      color: '#1F1E1C',
      backgroundColor: '#FFFFFF',
      textTransform: 'none',
      py: 0,
      px: 1.2,
      whiteSpace: 'nowrap',
      minWidth: 'max-content',
      '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#FAF9F6' },
    }}
  >
    {label}
  </Button>
);

const QuickCreateButton = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <Button
    onClick={onClick}
    variant="outlined"
    size="small"
    sx={{
      height: 30,
      fontSize: '13px',
      fontWeight: 500,
      textTransform: 'none',
      padding: '0 10px',
      borderColor: '#BDB9B1',
      color: '#1F1E1C',
      borderRadius: '6px',
      backgroundColor: '#FFFFFF',
      whiteSpace: 'nowrap',
      '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
    }}
  >
    {label}
  </Button>
);

interface BlockNoteFieldProps {
  placeholder: string;
  value: string;
  onChange: (text: string) => void;
  borderRadius?: string;
}

// Multi-line note under a block (PDF, image, text and link blocks)
const BlockNoteField = ({ placeholder, value, onChange, borderRadius = '6px' }: BlockNoteFieldProps) => (
  <TextField
    multiline
    rows={2}
    fullWidth
    placeholder={placeholder}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    sx={{
      '& .MuiOutlinedInput-root': {
        borderRadius,
        backgroundColor: '#FFFFFF',
        fontFamily: 'inherit',
        fontSize: '14px',
        lineHeight: 1.5,
        color: '#1F1E1C',
        '& fieldset': { borderColor: '#BDB9B1' },
        '&:hover fieldset': { borderColor: '#1F1E1C' },
        '&.Mui-focused fieldset': { borderColor: '#1F1E1C' },
      },
    }}
  />
);

interface BlockCardProps {
  block: SectionBlock;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  handleOpenMediaDialog: OpenMediaDialog;
  handleMoveBlock: (index: number, direction: 'up' | 'down') => void;
  handleRemoveBlock: (blockId: string) => void;
  handleUpdateBlockText: (blockId: string, newText: string) => void;
  handleEditVideoTitle: (blockId: string, video: VideoItem) => void;
  handleRemoveVideo: (blockId: string, videoId: string) => void;
  handleUpdateBlock: UpdateBlock;
  handleImageFile: HandleImageFile;
  handleOpenAssessmentDialog: (blockId: string, mode: AssessmentDialogMode) => void;
}

const BlockCard = ({
  block,
  index,
  isFirst,
  isLast,
  handleOpenMediaDialog,
  handleMoveBlock,
  handleRemoveBlock,
  handleUpdateBlockText,
  handleEditVideoTitle,
  handleRemoveVideo,
  handleUpdateBlock,
  handleImageFile,
  handleOpenAssessmentDialog,
}: BlockCardProps) => {
  const { t } = useTranslation();
  const badgeStyle = getBadgeStyle(block.type);
  // A Video Watch block holds several video lessons, each with its own title
  const hasTitle = block.type !== 'VIDEO WATCH';

  return (
    <Box key={block.id} sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
      {/* Up / Down Reorder Arrows on left */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, pt: 1 }}>
        <IconButton
          size="small"
          disabled={isFirst}
          onClick={() => handleMoveBlock(index, 'up')}
          aria-label={`Move ${block.type} block up`}
          sx={{
            width: 28,
            height: 28,
            borderRadius: '6px',
            border: '1px solid #BDB9B1',
            backgroundColor: '#FFFFFF',
            color: '#3D3B37',
            p: 0,
            '&:hover': { backgroundColor: '#F3F4F6' },
            '&.Mui-disabled': { opacity: 0.3 },
          }}
        >
          <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
        </IconButton>
        <IconButton
          size="small"
          disabled={isLast}
          onClick={() => handleMoveBlock(index, 'down')}
          aria-label={`Move ${block.type} block down`}
          sx={{
            width: 28,
            height: 28,
            borderRadius: '6px',
            border: '1px solid #BDB9B1',
            backgroundColor: '#FFFFFF',
            color: '#3D3B37',
            p: 0,
            '&:hover': { backgroundColor: '#F3F4F6' },
            '&.Mui-disabled': { opacity: 0.3 },
          }}
        >
          <KeyboardArrowDownIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Box>

      {/* Block Card Container */}
      <Paper
        elevation={0}
        sx={{
          flexGrow: 1,
          backgroundColor: '#FFFFFF',
          border: '1px solid #D6D3CC',
          borderRadius: '10px',
          p: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
        }}
      >
        {/* Block Header: Type Badge + Title + Remove Button */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, flexGrow: 1, minWidth: 0 }}>
            <Typography
              component="span"
              sx={{
                fontFamily: 'monospace',
                fontWeight: 600,
                fontSize: '11px',
                letterSpacing: '0.06em',
                borderRadius: '4px',
                py: 0.5,
                px: 1,
                whiteSpace: 'nowrap',
                ...badgeStyle,
              }}
            >
              {block.type}
            </Typography>
            {hasTitle && (
              <TextField
                size="small"
                variant="standard"
                fullWidth
                value={block.title ?? getDefaultBlockTitle(block.type)}
                placeholder={getDefaultBlockTitle(block.type)}
                onChange={(e) => handleUpdateBlock(block.id, { title: e.target.value })}
                inputProps={{ 'aria-label': t('SECTION_BLOCKS.BLOCK_TITLE'), maxLength: 200 }}
                sx={{ '& .MuiInputBase-input': { fontSize: '14px', fontWeight: 600, color: '#1F1E1C' } }}
              />
            )}
          </Box>

          <IconButton
            size="small"
            onClick={() => handleRemoveBlock(block.id)}
            sx={{
              color: '#9F1239',
              width: 28,
              height: 28,
              '&:hover': { backgroundColor: '#FEE2E2' },
            }}
            title="Remove block"
          >
            <RemoveCircleOutlineIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>

        {/* Block Content Renderers by Type */}
        {block.type === 'VIDEO WATCH' && (
          <VideoBlockBody
            block={block}
            handleOpenMediaDialog={handleOpenMediaDialog}
            handleEditVideoTitle={handleEditVideoTitle}
            handleRemoveVideo={handleRemoveVideo}
          />
        )}
        {block.type === 'PDF' && (
          <PdfBlockBody
            block={block}
            handleOpenMediaDialog={handleOpenMediaDialog}
            handleUpdateBlockText={handleUpdateBlockText}
          />
        )}
        {block.type === 'IMAGE' && (
          <ImageBlockBody block={block} handleImageFile={handleImageFile} handleUpdateBlock={handleUpdateBlock} />
        )}
        {block.type === 'FAQ' && <FaqBlockBody block={block} handleUpdateBlock={handleUpdateBlock} />}
        {block.type === 'ASSESSMENT' && (
          <AssessmentBlockBody
            block={block}
            handleUpdateBlock={handleUpdateBlock}
            handleOpenAssessmentDialog={handleOpenAssessmentDialog}
          />
        )}
        {!NON_TEXT_BLOCK_TYPES.has(block.type) && (
          <TextBlockBody
            block={block}
            handleUpdateBlockText={handleUpdateBlockText}
          />
        )}
      </Paper>
    </Box>
  );
};

interface SectionHeaderProps {
  basePath: string;
  courseId: string;
  course: CourseHierarchy | null;
  courseDisplayName: string;
  sectionPrefix: string;
  title: string;
  saveLoading: boolean;
  savingType: 'draft' | 'published' | null;
  handleSave: (status: 'draft' | 'published') => void;
  handleCancel: () => void;
}

const SectionHeader = ({
  basePath,
  courseId,
  course,
  courseDisplayName,
  sectionPrefix,
  title,
  saveLoading,
  savingType,
  handleSave,
  handleCancel,
}: SectionHeaderProps) => (
  <>
    {/* Top Breadcrumb Navigation */}
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2.5 }}>
      <Link href={basePath} style={{ textDecoration: 'none' }}>
        <Typography
          variant="body2"
          sx={{
            color: '#6B6862',
            fontSize: '13px',
            fontWeight: 500,
            '&:hover': { color: '#E6873C' },
          }}
        >
          Learning
        </Typography>
      </Link>
      <Typography variant="body2" sx={{ color: '#8A867F', fontSize: '13px' }}>
        /
      </Typography>
      <Link href={basePath} style={{ textDecoration: 'none' }}>
        <Typography
          variant="body2"
          sx={{
            color: '#6B6862',
            fontSize: '13px',
            fontWeight: 500,
            '&:hover': { color: '#E6873C' },
          }}
        >
          Courses
        </Typography>
      </Link>
      <Typography variant="body2" sx={{ color: '#8A867F', fontSize: '13px' }}>
        /
      </Typography>
      <Link href={`${basePath}/${courseId}`} style={{ textDecoration: 'none' }}>
        <Typography
          variant="body2"
          sx={{
            color: '#6B6862',
            fontSize: '13px',
            fontWeight: 500,
            '&:hover': { color: '#E6873C' },
          }}
        >
          {courseDisplayName}
        </Typography>
      </Link>
      <Typography variant="body2" sx={{ color: '#8A867F', fontSize: '13px' }}>
        /
      </Typography>
      <Typography variant="body2" sx={{ color: '#1F1E1C', fontSize: '13px', fontWeight: 600 }}>
        {sectionPrefix} {title || 'New Section'}
      </Typography>
    </Box>

    {/* Main Header Row */}
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        mb: 3,
        flexWrap: 'wrap',
        gap: 2,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="h4" sx={{ fontWeight: 600, color: '#1F1E1C', fontSize: '26px' }}>
          {sectionPrefix} · {title || 'New Section'}
        </Typography>
        <Chip
          label={course?.status || 'Draft'}
          size="small"
          sx={{
            textTransform: 'capitalize',
            backgroundColor: course?.status === 'published' ? '#DCFCE7' : '#FEF3C7',
            color: course?.status === 'published' ? '#14532D' : '#92400E',
            fontWeight: 600,
            fontSize: '11px',
            height: 24,
            borderRadius: '4px',
          }}
        />
        {course?.alias && (
          <Chip
            label={`Alias: ${course.alias}`}
            size="small"
            sx={{
              backgroundColor: '#EEEDE9',
              color: '#3D3B37',
              fontWeight: 500,
              fontSize: '11px',
              fontFamily: 'monospace',
              height: 24,
              borderRadius: '4px',
            }}
          />
        )}
      </Box>

      {/* Action Buttons: Cancel, Save (draft), Publish changes (published) */}
      <Box sx={{ display: 'flex', gap: 1.2, alignItems: 'center' }}>
        <Button
          variant="outlined"
          onClick={handleCancel}
          disabled={saveLoading}
          sx={{
            borderColor: '#BDB9B1',
            color: '#1F1E1C',
            backgroundColor: '#FFFFFF',
            fontWeight: 500,
            fontSize: '14px',
            textTransform: 'none',
            borderRadius: '6px',
            height: 38,
            px: 2,
            '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
          }}
        >
          Cancel
        </Button>

        <Button
          variant="outlined"
          onClick={() => handleSave('draft')}
          disabled={saveLoading}
          sx={{
            borderColor: '#BDB9B1',
            color: '#1F1E1C',
            backgroundColor: '#FFFFFF',
            fontWeight: 500,
            fontSize: '14px',
            textTransform: 'none',
            borderRadius: '6px',
            height: 38,
            px: 2,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
          }}
        >
          {saveLoading && savingType === 'draft' && (
            <CircularProgress size={16} sx={{ color: '#1F1E1C' }} />
          )}
          Save
        </Button>

        <Button
          variant="contained"
          onClick={() => handleSave('published')}
          disabled={saveLoading}
          sx={{
            backgroundColor: '#1F1E1C',
            color: '#FFFFFF',
            fontWeight: 500,
            fontSize: '14px',
            textTransform: 'none',
            borderRadius: '6px',
            height: 38,
            px: 2.5,
            boxShadow: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            '&:hover': { backgroundColor: '#000000', boxShadow: 'none' },
            '&.Mui-disabled': {
              backgroundColor: '#D6D3CC',
              color: '#8A867F',
            },
          }}
        >
          {saveLoading && savingType === 'published' && (
            <CircularProgress size={16} sx={{ color: '#FFFFFF' }} />
          )}
          Publish changes
        </Button>
      </Box>
    </Box>
  </>
);

export default function CreateSectionPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const { id } = router.query;
  const courseId = typeof id === 'string' ? id : '';
  // Lessons already attached to the module being edited; only newly picked ones are attached on save
  const attachedLessonIds = useRef<Set<string>>(new Set());
  const editingModuleId = typeof router.query.moduleId === 'string' ? router.query.moduleId : '';
  // "Add Objectives / Summary / FAQ" on the course page: a new section that becomes that course-level item
  const courseItem = !editingModuleId && isCourseItemKind(router.query.courseItem) ? router.query.courseItem : null;
  // "Add sub-section" on the course page: the section the new sub-section goes under
  const newParentId = !editingModuleId && typeof router.query.parentId === 'string' ? router.query.parentId : null;
  const placement = useRef<SubSectionPlacement | null>(null);
  const basePath = router.asPath.startsWith('/courses') ? '/courses' : '/content/courses';

  const [course, setCourse] = useState<CourseHierarchy | null>(null);

  // Section Details Form
  const [title, setTitle] = useState<string>('');
  const [duration, setDuration] = useState<string>('');
  const [sectionPrefix, setSectionPrefix] = useState<string>('1.1');

  // Blocks in Section (Default: single text block)
  const [blocks, setBlocks] = useState<SectionBlock[]>([
    {
      id: 'blk-text',
      type: 'TEXT',
      title: getDefaultBlockTitle('TEXT'),
      text: DEFAULT_INTRO_TEXT,
    },
  ]);

  // Assessment block whose builder ("create") or picker ("pick") is open
  const [assessmentDialog, setAssessmentDialog] = useState<{ blockId: string; mode: AssessmentDialogMode } | null>(null);

  // Saving state & Notifications
  const [saveLoading, setSaveLoading] = useState<boolean>(false);
  const [savingType, setSavingType] = useState<'draft' | 'published' | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [snackbarSeverity, setSnackbarSeverity] = useState<'success' | 'error' | 'info'>('success');

  // Media Picker Dialog State (matching prototype L4b)
  const [mediaDialogOpen, setMediaDialogOpen] = useState<boolean>(false);
  const [mediaActiveTab, setMediaActiveTab] = useState<MediaTab>('videos');
  const [mediaSearchQuery, setMediaSearchQuery] = useState<string>('');
  const [targetBlockIdForMedia, setTargetBlockIdForMedia] = useState<string | null>(null);
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);

  // Content items state
  const [libraryVideos, setLibraryVideos] = useState<ContentMediaItem[]>(FALLBACK_VIDEOS);
  const [libraryPdfs, setLibraryPdfs] = useState<ContentMediaItem[]>(FALLBACK_PDFS);
  const [mediaLoading, setMediaLoading] = useState<boolean>(false);

  // Load Course Hierarchy & Details
  useEffect(() => {
    if (!courseId) return;
    getCourseHierarchy(courseId)
      .then((data) =>
        applyCourseHierarchy(data, router.query.moduleId, {
          setCourse,
          setBlocks,
          setSectionPrefix,
          setTitle,
          setDuration,
          attachedLessonIds,
          placement,
        }, courseItem, newParentId)
      )
      .catch((err) => {
        console.error('Failed to load course details:', err);
      });
  }, [courseId, router.query.moduleId, courseItem, newParentId]);

  // Unsaved edits are kept in this browser until Save / Publish changes, then put back when the section reopens.
  // Uploads in progress are left out; a draft is kept only when the section differs from what was loaded.
  const draftValues = useMemo(
    () => ({ title, duration, blocks: blocks.map(({ uploadProgress, ...rest }) => rest) }),
    [title, duration, blocks]
  );
  const loadedSnapshot = useRef<string | null>(null);
  useEffect(() => {
    if (course && loadedSnapshot.current === null) loadedSnapshot.current = JSON.stringify(draftValues);
  }, [course, draftValues]);
  const sectionDraft = useFormDraft({
    key: courseId
      ? `section:${courseId}:${editingModuleId || 'new'}${courseItem ? `:${courseItem}` : ''}${newParentId ? `:in:${newParentId}` : ''}`
      : null,
    values: draftValues,
    hasContent: loadedSnapshot.current !== null && JSON.stringify(draftValues) !== loadedSnapshot.current,
    ready: Boolean(course),
    apply: (d) => {
      setTitle(d.title || '');
      setDuration(d.duration || '');
      if (Array.isArray(d.blocks) && d.blocks.length > 0) setBlocks(d.blocks as SectionBlock[]);
    },
  });
  const discardSectionDraft = () => {
    sectionDraft.clear();
    window.location.reload();
  };

  const fetchLessonsFromApi = useCallback(
    () => loadLibraryLessons({ setMediaLoading, setLibraryVideos, setLibraryPdfs }),
    []
  );

  useEffect(() => {
    fetchLessonsFromApi();
  }, [fetchLessonsFromApi]);

  const handleOpenMediaDialog = (tab: MediaTab, blockId?: string) => {
    setMediaActiveTab(tab);
    setTargetBlockIdForMedia(blockId || null);
    setSelectedMediaIds([]);
    setMediaSearchQuery('');
    setMediaDialogOpen(true);
    fetchLessonsFromApi();
  };

  const handleToggleMediaSelect = (id: string) => {
    setSelectedMediaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const displayedItems = useMemo(() => {
    const libraries: Record<MediaTab, ContentMediaItem[]> = {
      videos: libraryVideos,
      pdfs: libraryPdfs,
    };
    return filterMediaItems(libraries[mediaActiveTab], mediaSearchQuery);
  }, [mediaActiveTab, libraryVideos, libraryPdfs, mediaSearchQuery]);

  const handleAddSelectedMedia = () => {
    if (selectedMediaIds.length === 0) return;

    const libraries: Record<MediaTab, ContentMediaItem[]> = {
      videos: libraryVideos,
      pdfs: libraryPdfs,
    };
    const selected = libraries[mediaActiveTab].filter((item) => selectedMediaIds.includes(item.id));
    const addToBlocks = ADD_MEDIA_TO_BLOCKS[mediaActiveTab];
    const stamp = Date.now();
    setBlocks((prev) => addToBlocks(prev, selected, targetBlockIdForMedia, stamp));

    setMediaDialogOpen(false);
    setTargetBlockIdForMedia(null);
    setSelectedMediaIds([]);
    setMediaSearchQuery('');
  };

  // "+ Create new video / PDF" in the picker: the form opens over the editor, and a saved item joins the section
  const [quickCreateTab, setQuickCreateTab] = useState<MediaTab | null>(null);

  const handleQuickCreated = (tab: MediaTab, created: CreatedLessonItem) => {
    const item: ContentMediaItem = {
      id: created.lessonId,
      title: created.title,
      duration: created.duration || '[—]',
      url: created.url,
      source: tab === 'videos' ? 'LMS Video' : 'PDF',
    };
    setBlocks((prev) => ADD_MEDIA_TO_BLOCKS[tab](prev, [item], targetBlockIdForMedia, Date.now()));
    setQuickCreateTab(null);
    setMediaDialogOpen(false);
    setTargetBlockIdForMedia(null);
    setSelectedMediaIds([]);
    setMediaSearchQuery('');
    fetchLessonsFromApi();
    setSnackbarSeverity('success');
    setSnackbarMessage(
      `"${created.title}" was created and added to this section. Save or publish the section to keep it.`
    );
  };

  const handleMoveBlock = (index: number, direction: 'up' | 'down') => {
    const newBlocks = moveBlock(blocks, index, direction);
    if (newBlocks) setBlocks(newBlocks);
  };

  const handleRemoveBlock = (blockId: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== blockId));
  };

  const handleUpdateBlockText = (blockId: string, newText: string) => {
    setBlocks((prev) => prev.map((b) => (b.id === blockId ? { ...b, text: newText } : b)));
  };

  const handleEditVideoTitle = (blockId: string, video: VideoItem) => {
    const newTitle = prompt('Edit video title:', video.title);
    if (newTitle) {
      setBlocks(renameVideoInBlocks(blocks, blockId, video.id, newTitle));
    }
  };

  const handleRemoveVideo = (blockId: string, videoId: string) => {
    setBlocks(
      blocks.map((b) =>
        b.id === blockId ? { ...b, videos: (b.videos || []).filter((v) => v.id !== videoId) } : b
      )
    );
  };

  // Merge changes into one block (functional update, so uploads and async loads never overwrite newer edits)
  const handleUpdateBlock: UpdateBlock = useCallback((blockId: string, patch: Partial<SectionBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === blockId ? { ...b, ...patch } : b)));
  }, []);

  // Image block: check type and size, then POST /lms-service/v1/media/upload-image with progress
  const handleImageFile: HandleImageFile = async (blockId, file) => {
    if (!IMAGE_UPLOAD_TYPES.includes(file.type)) return { key: 'SECTION_BLOCKS.IMAGE_TYPE_ERROR' };
    if (file.size > IMAGE_UPLOAD_MAX_BYTES) return { key: 'SECTION_BLOCKS.IMAGE_SIZE_ERROR' };
    handleUpdateBlock(blockId, { uploadProgress: 0 });
    try {
      const { url } = await uploadLessonImage(file, (percent) => handleUpdateBlock(blockId, { uploadProgress: percent }));
      handleUpdateBlock(blockId, { mediaUrl: url, mediaName: file.name, uploadProgress: null });
      return null;
    } catch (err: any) {
      handleUpdateBlock(blockId, { uploadProgress: null });
      // 400: no file / wrong type / "File too large. Maximum size is 10 MB." - shown as the server words it
      const data = err?.response?.data;
      const serverMessage = data?.params?.errmsg || data?.message || data?.error;
      return typeof serverMessage === 'string' && serverMessage
        ? { message: serverMessage }
        : { key: 'SECTION_BLOCKS.IMAGE_UPLOAD_ERROR' };
    }
  };

  const handleOpenAssessmentDialog = (blockId: string, mode: AssessmentDialogMode) => {
    setAssessmentDialog({ blockId, mode });
  };

  // Point an Assessment block at a test; a block still titled by default takes the test's name
  const applyAssessmentToBlock = (blockId: string, picked: PickedAssessment) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const keepsTitle = Boolean(b.title?.trim()) && b.title !== getDefaultBlockTitle('ASSESSMENT');
        return {
          ...b,
          testId: picked.testId,
          testTitle: picked.title,
          testDescription: picked.description,
          questionCount: picked.questionCount,
          title: keepsTitle ? b.title : picked.title || b.title,
        };
      })
    );
    setAssessmentDialog(null);
  };

  const handleAssessmentCreated = (created: CreatedAssessment) => {
    if (!assessmentDialog) return;
    applyAssessmentToBlock(assessmentDialog.blockId, created);
  };

  // Add Block functions
  const createBlock = (type: SectionBlockType): SectionBlock => ({
    id: `blk-${Date.now()}`,
    type,
    title: getDefaultBlockTitle(type),
    text: '',
    faqs: type === 'FAQ' ? [{ id: newFaqId(), question: '', answer: '' }] : undefined,
  });

  const handleAddBlock = () => {
    setBlocks((prev) => [...prev, createBlock('TEXT')]);
  };

  const handleAddBlockType = (type: SectionBlockType) => {
    const mediaTab = MEDIA_TAB_FOR_BLOCK_TYPE[type];
    if (mediaTab) {
      handleOpenMediaDialog(mediaTab);
      return;
    }
    setBlocks((prev) => [...prev, createBlock(type)]);
  };

  const handleSave = async (status: 'draft' | 'published') => {
    if (!courseId) {
      setSnackbarSeverity('error');
      setSnackbarMessage('Course ID is missing. Cannot save section.');
      return;
    }
    const invalidKey = getBlocksValidationKey(blocks);
    if (invalidKey) {
      setSnackbarSeverity('error');
      setSnackbarMessage(t(invalidKey));
      return;
    }

    setSaveLoading(true);
    setSavingType(status);
    try {
      await saveSection(
        {
          courseId,
          title,
          sectionPrefix,
          blocks,
          course,
          editingModuleId,
          attachedLessonIds: attachedLessonIds.current,
          placement: placement.current,
          notify: (severity, message) => {
            setSnackbarSeverity(severity);
            setSnackbarMessage(message);
          },
          afterSave: (moduleId) =>
            courseItem ? setCourseItem(courseId, courseItem, moduleId) : normalizeCourseOrder(courseId),
          redirect: (delayMs) => {
            sectionDraft.clear();
            setTimeout(() => {
              router.push(`${basePath}/${courseId}`);
            }, delayMs);
          },
        },
        status
      );
    } finally {
      setSaveLoading(false);
      setSavingType(null);
    }
  };

  const handleCancel = () => {
    router.push(`${basePath}/${courseId}`);
  };

  const courseDisplayName = course?.title || course?.name || 'Selected Course';
  const language = course?.detectedLanguage || 'English';

  const selectedCount = selectedMediaIds.length;

  return (
    <Box sx={{ py: 1, backgroundColor: '#F4F3EF', minHeight: 'calc(100vh - 120px)', m: -2, p: 3 }}>
      <SectionHeader
        basePath={basePath}
        courseId={courseId}
        course={course}
        courseDisplayName={courseDisplayName}
        sectionPrefix={sectionPrefix}
        title={title}
        saveLoading={saveLoading}
        savingType={savingType}
        handleSave={handleSave}
        handleCancel={handleCancel}
      />

      <DraftRestoredBanner restoredAt={sectionDraft.restoredAt} onDiscard={discardSectionDraft} />

      {/* 2-Column Content Grid */}
      <Grid container spacing={3}>
        {/* Left Column: Learning Content (2/3 width) */}
        <Grid item xs={12} md={8}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h6" sx={{ fontSize: '17px', fontWeight: 600, color: '#1F1E1C', mb: 0.5 }}>
              Learning content
            </Typography>

            {/* Blocks List */}
            {blocks.map((block, index) => (
              <BlockCard
                key={block.id}
                block={block}
                index={index}
                isFirst={index === 0}
                isLast={index === blocks.length - 1}
                handleOpenMediaDialog={handleOpenMediaDialog}
                handleMoveBlock={handleMoveBlock}
                handleRemoveBlock={handleRemoveBlock}
                handleUpdateBlockText={handleUpdateBlockText}
                handleEditVideoTitle={handleEditVideoTitle}
                handleRemoveVideo={handleRemoveVideo}
                handleUpdateBlock={handleUpdateBlock}
                handleImageFile={handleImageFile}
                handleOpenAssessmentDialog={handleOpenAssessmentDialog}
              />
            ))}

            {/* Bottom + Add Block Bar with Menu (Toolbar formatted as per user's edit) */}
            <Box
              sx={{
                display: 'flex',
                gap: 1.5,
                alignItems: 'center',
                pl: { xs: 0, sm: 5 },
                mt: 1,
                flexWrap: 'wrap',
              }}
            >
              {/* Inline Block Type Selection Toolbar */}
              <Paper
                elevation={1}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.8,
                  p: '5px 10px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #BDB9B1',
                  borderRadius: '8px',
                  boxShadow: '0 4px 16px rgba(31,30,28,0.08)',
                  whiteSpace: 'nowrap',
                  flexWrap: 'nowrap',
                  overflowX: 'auto',
                }}
              >
                <Button
                  variant="outlined"
                  onClick={handleAddBlock}
                  sx={{
                    borderColor: '#BDB9B1',
                    color: '#1F1E1C',
                    backgroundColor: '#FFFFFF',
                    fontWeight: 500,
                    fontSize: '13px',
                    textTransform: 'none',
                    borderRadius: '6px',
                    height: 34,
                    px: 1.8,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    minWidth: 'max-content',
                    '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#F9F9F8' },
                  }}
                >
                  + Add block
                </Button>
                {BLOCK_TYPE_BUTTONS.map(([type, label]) => (
                  <BlockTypeButton key={type} label={label} onClick={() => handleAddBlockType(type)} />
                ))}
                {MORE_BLOCK_TYPE_BUTTONS.map(([type, labelKey]) => (
                  <BlockTypeButton key={type} label={t(labelKey)} onClick={() => handleAddBlockType(type)} />
                ))}

                {/* Optional Divider */}
                {/* <Box sx={{ width: 1, height: 18, backgroundColor: '#D6D3CC', mx: 0.5, flexShrink: 0 }} /> */}

                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => handleOpenMediaDialog('videos')}
                  sx={{
                    height: 28,
                    fontSize: '12px',
                    borderColor: '#BDB9B1',
                    color: '#1F1E1C',
                    backgroundColor: '#FFFFFF',
                    textTransform: 'none',
                    py: 0,
                    px: 1.2,
                    whiteSpace: 'nowrap',
                    minWidth: 'max-content',
                    flexShrink: 0,
                    '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#FAF9F6' },
                  }}
                >
                  + Video
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => handleOpenMediaDialog('pdfs')}
                  sx={{
                    height: 28,
                    fontSize: '12px',
                    borderColor: '#BDB9B1',
                    color: '#1F1E1C',
                    backgroundColor: '#FFFFFF',
                    textTransform: 'none',
                    py: 0,
                    px: 1.2,
                    whiteSpace: 'nowrap',
                    minWidth: 'max-content',
                    flexShrink: 0,
                    '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#FAF9F6' },
                  }}
                >
                  + PDF
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => handleAddBlockType('IMAGE')}
                  sx={{
                    height: 28,
                    fontSize: '12px',
                    borderColor: '#BDB9B1',
                    color: '#1F1E1C',
                    backgroundColor: '#FFFFFF',
                    textTransform: 'none',
                    py: 0,
                    px: 1.2,
                    whiteSpace: 'nowrap',
                    minWidth: 'max-content',
                    flexShrink: 0,
                    '&:hover': { borderColor: '#1F1E1C', backgroundColor: '#FAF9F6' },
                  }}
                >
                  + Image
                </Button>
              </Paper>
            </Box>
          </Box>
        </Grid>

        {/* Right Column: Section details & Real Selected Course Details (1/3 width) */}
        <SectionSidebar
          course={course}
          courseId={courseId}
          title={title}
          setTitle={setTitle}
          duration={duration}
          setDuration={setDuration}
          sectionPrefix={sectionPrefix}
          courseDisplayName={courseDisplayName}
          language={language}
        />
      </Grid>

      {/* Prototype-Accurate Media Picker Dialog (L4b - Add from content library) */}
      <MediaPickerDialog
        title={title}
        sectionPrefix={sectionPrefix}
        mediaDialogOpen={mediaDialogOpen}
        setMediaDialogOpen={setMediaDialogOpen}
        mediaActiveTab={mediaActiveTab}
        setMediaActiveTab={setMediaActiveTab}
        mediaSearchQuery={mediaSearchQuery}
        setMediaSearchQuery={setMediaSearchQuery}
        selectedMediaIds={selectedMediaIds}
        setSelectedMediaIds={setSelectedMediaIds}
        libraryVideos={libraryVideos}
        libraryPdfs={libraryPdfs}
        mediaLoading={mediaLoading}
        handleToggleMediaSelect={handleToggleMediaSelect}
        displayedItems={displayedItems}
        handleAddSelectedMedia={handleAddSelectedMedia}
        selectedCount={selectedCount}
        onQuickCreate={setQuickCreateTab}
      />

      {/* "+ Create new video / PDF": the content library form; Save and assign adds the new item to this section */}
      <Dialog
        open={quickCreateTab !== null}
        onClose={() => setQuickCreateTab(null)}
        fullScreen
        PaperProps={{ sx: { backgroundColor: '#F4F3EF' } }}
      >
        <Box sx={{ p: 3 }}>
          {quickCreateTab === 'videos' && (
            <VideoLessonForm
              embedded={{ onCreated: (item) => handleQuickCreated('videos', item), onCancel: () => setQuickCreateTab(null) }}
            />
          )}
          {quickCreateTab === 'pdfs' && (
            <PdfLessonForm
              embedded={{ onCreated: (item) => handleQuickCreated('pdfs', item), onCancel: () => setQuickCreateTab(null) }}
            />
          )}
        </Box>
      </Dialog>

      {/* Assessment block: pick an existing assessment */}
      <AssessmentPickerDialog
        open={assessmentDialog?.mode === 'pick'}
        onClose={() => setAssessmentDialog(null)}
        onSelect={(picked) => assessmentDialog && applyAssessmentToBlock(assessmentDialog.blockId, picked)}
      />

      {/* Assessment block: create a new MCQ in the assessment builder (test only; the block adds the lesson) */}
      <Dialog
        open={assessmentDialog?.mode === 'create'}
        onClose={() => setAssessmentDialog(null)}
        fullScreen
        PaperProps={{ sx: { backgroundColor: '#F4F3EF' } }}
      >
        <Box sx={{ p: 3 }}>
          {assessmentDialog?.mode === 'create' && (
            <AssessmentBuilder onCreated={handleAssessmentCreated} onCancel={() => setAssessmentDialog(null)} />
          )}
        </Box>
      </Dialog>

      {/* Snackbar notification */}
      <Snackbar
        open={Boolean(snackbarMessage)}
        autoHideDuration={3000}
        onClose={() => setSnackbarMessage(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={snackbarSeverity} sx={{ width: '100%', boxShadow: 3 }}>
          {snackbarMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
}

export const getStaticProps = async ({ locale }: { locale: string }) => {
  return {
    props: {
      ...(await serverSideTranslations(locale || 'en', ['common'], nextI18NextConfig as any, ['en', 'mr', 'hi'])),
    },
  };
};

export const getStaticPaths = () => ({
  paths: [],
  fallback: 'blocking',
});
