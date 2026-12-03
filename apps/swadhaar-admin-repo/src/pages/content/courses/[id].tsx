import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/router';
import {
  Box,
  Typography,
  Chip,
  IconButton,
  Tooltip,
  Paper,
  Grid,
  Skeleton,
  Collapse,
  Alert,
  Snackbar,
  CircularProgress,
} from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import QuizOutlinedIcon from '@mui/icons-material/QuizOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../../next-i18next.config.js';
import {
  getCourseHierarchy,
  CourseHierarchy,
  CourseHierarchyChild,
  parseCourseName,
  updateCourseStatus,
  updateCourseDetails,
  deleteLmsLesson,
  updateLmsLesson,
  courseLanguageLabelKey,
  createTextLesson,
  deleteModule,
  updateModule,
} from '@/services/CourseService';
import {
  COURSE_ITEM_KINDS,
  COURSE_ITEM_SECTION_TITLES,
  CourseItemKind,
  CourseItemMove,
  applyCourseItemMoves,
  createItemSection,
  needsReorder,
  orderedSections,
  planCourseItemMoves,
  readCourseItems,
  regularSections,
  saveSectionOrder,
  setCourseItem,
} from '@/utils/courseLevelItems';
import { subSectionPrefix } from '@/utils/subSections';
import CourseVersionsCard from '@/components/content/CourseVersionsCard';
import { getCoursePathway } from '@/services/PathwayService';
import LifecycleChip from '@/components/common/LifecycleChip';
import ContentPreviewModal, { PreviewContentData } from '@/components/common/ContentPreviewModal';
import CommonButton from '@/components/common/CommonButton';
import { toLessonPreview } from '@/components/content/CoursePreviewDialog';
import CommonDialog from '@/components/common/CommonDialog';
import CommonTextField from '@/components/common/CommonTextField';
import DeleteCourseDialog from '@/components/content/DeleteCourseDialog';
import { BRAND, NEUTRAL } from '@/styles/customTheme';

const CARD_SX = {
  backgroundColor: 'background.paper',
  border: `1px solid ${NEUTRAL.border}`,
  borderRadius: '10px',
  overflow: 'hidden',
};

const BREADCRUMB_LINK_SX = {
  color: NEUTRAL.muted,
  fontSize: '13px',
  fontWeight: 500,
  '&:hover': { color: 'primary.main' },
};

const REORDER_BUTTON_SX = {
  width: 26,
  height: 26,
  borderRadius: '4px',
  border: `1px solid ${NEUTRAL.border}`,
  backgroundColor: 'background.paper',
  color: NEUTRAL.ink,
  '&:hover': { backgroundColor: '#F3F4F6' },
  '&.Mui-disabled': { opacity: 0.4 },
};

const COURSE_ITEM_ROW_SX = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 1.5,
  p: '12px 18px',
};

type Translate = (key: string, options?: Record<string, unknown>) => string;

const SMALL_OUTLINED_BUTTON_SX = { fontSize: '12px', py: 0.5, px: 1.5 };

const getLessonIcon = (format?: string, subFormat?: string | null) => {
  const f = (format || '').toLowerCase();
  const sf = (subFormat || '').toLowerCase();
  if (f === 'video' || sf.includes('youtube')) {
    return <PlayCircleOutlineIcon sx={{ color: 'primary.main', fontSize: 20 }} />;
  }
  if (f === 'document' || sf.includes('pdf')) {
    return <DescriptionOutlinedIcon sx={{ color: '#0284C7', fontSize: 20 }} />;
  }
  if (f === 'test' || sf.includes('quiz') || sf.includes('assessment') || sf.includes('feedback')) {
    return <QuizOutlinedIcon sx={{ color: '#7C3AED', fontSize: 20 }} />;
  }
  if (f === 'image' || sf === 'image') {
    return <ImageOutlinedIcon sx={{ color: '#0369A1', fontSize: 20 }} />;
  }
  if (f.includes('text') || sf.startsWith('text')) {
    return <ArticleOutlinedIcon sx={{ color: NEUTRAL.muted, fontSize: 20 }} />;
  }
  return <PlayCircleOutlineIcon sx={{ color: 'primary.main', fontSize: 20 }} />;
};

/** Format label for a lesson row: sub-format, then format, then primary category. */
const getUnitFormatLabel = (unit: CourseHierarchyChild, t: Translate): string => {
  if (unit.subFormat) return unit.subFormat.replace('.', ' ').toUpperCase();
  if (unit.format) return unit.format.toUpperCase();
  return unit.primaryCategory || t('COURSES.DETAIL.LESSON_FALLBACK');
};

/** Summary line under a section name: lesson count and first lesson names, or its description. */
const getSectionSummary = (section: CourseHierarchyChild, t: Translate): string => {
  const childUnits = section.children || [];
  if (childUnits.length > 0) {
    return t('COURSES.DETAIL.SECTION_LESSONS_SUMMARY', {
      count: childUnits.length,
      names: childUnits.slice(0, 3).map((u) => u.name).join(' · '),
    });
  }
  return section.description?.replace(/<[^<>]*>/g, '').trim() || t('COURSES.DETAIL.MODULE_CONTENT');
};

const SECTION_SKELETON_KEYS = ['section-sk-1', 'section-sk-2', 'section-sk-3', 'section-sk-4'];

const customModulesKey = (courseId: string) => `swadhaar_custom_modules_${courseId}`;

const audienceToText = (audience: unknown): string => {
  if (Array.isArray(audience)) return audience.join(', ');
  return (audience as string) || 'Field trainers and learners';
};

/** Modules created locally for a course (cached in localStorage) */
const readCustomSections = (courseId: string): CourseHierarchyChild[] => {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(customModulesKey(courseId));
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
};

/** Locally cached modules are only a fallback; drops any the API already returns and persists the rest */
const pruneCustomSections = (
  courseId: string,
  customSections: CourseHierarchyChild[],
  apiSections: any[]
): CourseHierarchyChild[] => {
  // A sub-section the API returns inside its section counts as returned too
  const apiIds = new Set(
    apiSections.flatMap((s: any) =>
      [s, ...(s.subSections || [])].flatMap((m: any) => [m.moduleId, m.identifier, m.id].filter(Boolean))
    )
  );
  const pendingCustom = customSections.filter(
    (c: any) => isLmsId(c.moduleId) && !apiIds.has(c.moduleId) && !apiIds.has(c.identifier)
  );
  if (typeof window !== 'undefined' && pendingCustom.length !== customSections.length) {
    try {
      const key = customModulesKey(courseId);
      if (pendingCustom.length) localStorage.setItem(key, JSON.stringify(pendingCustom));
      else localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
  return pendingCustom;
};

/** Swap an item with its neighbour; null when the move is out of range */
const swapItems = <T,>(list: T[], index: number, direction: 'up' | 'down'): T[] | null => {
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= list.length) return null;
  const next = [...list];
  [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
  return next;
};

// Only modules and lessons that exist in the LMS (UUIDs) can be reordered there; locally cached ones are skipped
const isLmsId = (id?: string): id is string => !!id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/**
 * Store ordering = position (1, 2, 3...) for every item, so ties and gaps left by older data are fixed too.
 * Returns the items with their new ordering.
 */
const saveOrdering = async (
  items: CourseHierarchyChild[],
  getId: (item: CourseHierarchyChild) => string | undefined,
  update: (id: string, ordering: number) => Promise<unknown>
): Promise<CourseHierarchyChild[]> => {
  await Promise.all(
    items.map((item, i) => {
      const id = getId(item);
      return isLmsId(id) ? update(id, i + 1) : null;
    })
  );
  return items.map((item, i) => ({ ...item, ordering: i + 1 }));
};

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Objectives kept in the course details (params.objectives, from the old Create Course form) */
const readLegacyObjectives = (course: CourseHierarchy | null): string[] => {
  const raw = course?.params?.objectives;
  return Array.isArray(raw) ? raw.map((o) => String(o ?? '').trim()).filter(Boolean) : [];
};

const hasObjectivesBlock = (sections: CourseHierarchyChild[]): boolean =>
  sections.some((s) => (s.children || []).some((l) => String(l.subFormat || '').toLowerCase() === 'text.objectives'));

/** Translation key of a course-level item, e.g. COURSE_ITEMS.OBJECTIVES */
const itemKey = (kind: CourseItemKind, suffix = ''): string => `COURSE_ITEMS.${kind.toUpperCase()}${suffix}`;

export default function CourseDetailsPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const { id } = router.query;
  const courseId = typeof id === 'string' ? id : '';

  const [loading, setLoading] = useState<boolean>(true);
  const [course, setCourse] = useState<CourseHierarchy | null>(null);
  const [sections, setSections] = useState<CourseHierarchyChild[]>([]);
  const [expandedSection, setExpandedSection] = useState<string | null>(null);
  // Stores an i18n key so the message re-renders in the active language
  const [errorKey, setErrorKey] = useState<string | null>(null);

  // Edit Course Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editAudience, setEditAudience] = useState('');

  // Native In-App Preview Modal State (No external player/workspace MFE)
  const [previewItem, setPreviewItem] = useState<PreviewContentData | null>(null);
  // Lesson awaiting delete confirmation
  const [lessonToDelete, setLessonToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deletingLesson, setDeletingLesson] = useState(false);

  // Toast Notifications
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastSeverity, setToastSeverity] = useState<'success' | 'info' | 'error'>('success');

  // Action Loading for Save & Publish buttons
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [actionType, setActionType] = useState<'draft' | 'published' | null>(null);

  // Delete course: takes it out of its learning path and groups, withdraws its learners, then deletes it
  const [deleteCourseOpen, setDeleteCourseOpen] = useState(false);

  // Learning path this course belongs to (params.pathwayId)
  const [coursePath, setCoursePath] = useState<{ id: string; name: string; step: number; total: number } | null>(null);
  useEffect(() => {
    if (!courseId || courseId.startsWith('new')) return;
    getCoursePathway(courseId)
      .then(setCoursePath)
      .catch((err) => console.error('Failed to load the learning path of the course:', err));
  }, [courseId]);

  // Objectives from the old Create Course form (params.objectives) can become a first "Course Objectives" section
  const [addingObjectives, setAddingObjectives] = useState(false);

  const fetchHierarchy = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setErrorKey(null);

    // If new course initialized from Create Course page
    if (courseId === 'new' || courseId.startsWith('new')) {
      const title = (router.query.title as string) || 'New Course';
      const audience = (router.query.audience as string) || 'New field trainers and Community Resource Persons';
      setCourse({
        courseId: courseId,
        identifier: courseId,
        title: title,
        name: title,
        status: 'Draft',
        audience: audience,
        leafNodesCount: 0,
        children: [],
      });
      setEditTitle(title);
      setEditAudience(audience);
      setSections([]);
      setLoading(false);
      return;
    }

    try {
      const data = await getCourseHierarchy(courseId);
      setCourse(data);
      setEditTitle(data.title || data.name || '');
      setEditAudience(audienceToText(data.audience));

      // In LMS, course children are the modules, and module children are lessons
      const apiSections = data.children || [];
      const customSections = readCustomSections(courseId);
      const pendingCustom = pruneCustomSections(courseId, customSections, apiSections);
      setSections([...apiSections, ...pendingCustom]);
      // Course-level items keep fixed places (Objectives first; Summary, FAQ, Assessment last): a section added
      // later, e.g. at the end, is put back before them
      const loadedItems = readCourseItems(data, apiSections);
      if (needsReorder(apiSections, loadedItems)) {
        saveSectionOrder(orderedSections(regularSections(apiSections, loadedItems), loadedItems))
          .then((ordered) => setSections([...ordered, ...pendingCustom]))
          .catch((err) => console.error('Failed to put the course-level items in place:', err));
      }
    } catch (err) {
      console.error('Failed to load course hierarchy:', err);
      const customSections = readCustomSections(courseId);
      if (customSections.length > 0) {
        setSections(customSections);
      } else {
        setErrorKey('COURSES.DETAIL.LOAD_ERROR');
      }
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    fetchHierarchy();
  }, [fetchHierarchy]);

  // A move is saved to the LMS straight away; arrows are disabled until it finishes
  const [reordering, setReordering] = useState(false);

  const runReorder = async (optimistic: CourseHierarchyChild[], save: () => Promise<CourseHierarchyChild[]>) => {
    setSections(optimistic);
    setReordering(true);
    try {
      setSections(await save());
      setToastSeverity('success');
      setToastMessage(t('COURSES.DETAIL.ORDER_SAVED', 'Order saved'));
    } catch (err: any) {
      console.error('Failed to save the new order:', err);
      setToastSeverity('error');
      setToastMessage(
        err?.response?.data?.params?.errmsg || t('COURSES.DETAIL.ORDER_SAVE_ERROR', 'Could not save the new order')
      );
      // Some updates may have gone through: show what the LMS actually has
      fetchHierarchy();
    } finally {
      setReordering(false);
    }
  };

  // Course-level items (Objectives, Summary, FAQ, Assessment) and the course's other sections
  const courseItems = readCourseItems(course, sections);
  const otherSections = regularSections(sections, courseItems);

  // Move a section up or down among the other sections; course-level items keep their places
  // PATCH /lms-service/v1/modules/:moduleId { ordering }
  const handleMoveSection = (index: number, direction: 'up' | 'down') => {
    const moved = swapItems(otherSections, index, direction);
    if (!moved || reordering) return;
    const full = orderedSections(moved, courseItems);
    runReorder(full, () => saveSectionOrder(full));
  };

  // Move a lesson inside its section: PATCH /lms-service/v1/lessons/:lessonId { ordering }
  // sectionIndex is the section's place in `sections`
  const handleMoveLesson = (sectionIndex: number, lessonIndex: number, direction: 'up' | 'down') => {
    const moved = swapItems(sections[sectionIndex]?.children || [], lessonIndex, direction);
    if (!moved || reordering) return;
    const withChildren = (children: CourseHierarchyChild[]) =>
      sections.map((s, i) => (i === sectionIndex ? { ...s, children } : s));
    runReorder(withChildren(moved), async () =>
      withChildren(await saveOrdering(moved, (l) => l.lessonId, (id, ordering) => updateLmsLesson(id, { ordering })))
    );
  };

  // New first section "Course Objectives" holding one Objectives block whose HTML is the old list; the other
  // sections move down one place. params.objectives is left as it is.
  const handleAddObjectivesSection = async () => {
    const objectives = readLegacyObjectives(course);
    if (!courseId || objectives.length === 0 || addingObjectives) return;
    setAddingObjectives(true);
    try {
      const moduleId = await createItemSection(courseId, COURSE_ITEM_SECTION_TITLES.objectives, 1, 'published');
      await createTextLesson({
        courseId,
        moduleId,
        title: 'Objectives',
        description: `<ul>${objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>`,
        ordering: 1,
        subFormat: 'text.objectives',
        status: 'published',
      });
      // It becomes the course-level Objectives item, which is always first
      await setCourseItem(courseId, 'objectives', moduleId);
      setToastSeverity('success');
      setToastMessage(t('SECTION_BLOCKS.OBJECTIVES_SECTION_ADDED'));
    } catch (err: any) {
      console.error('Failed to add the objectives section:', err);
      setToastSeverity('error');
      setToastMessage(err?.response?.data?.params?.errmsg || t('SECTION_BLOCKS.OBJECTIVES_SECTION_ERROR'));
    } finally {
      setAddingObjectives(false);
      fetchHierarchy();
    }
  };

  const handleToggleExpand = (sectionId: string) => {
    setExpandedSection((prev) => (prev === sectionId ? null : sectionId));
  };

  const handleSaveEditCourse = async () => {
    const title = editTitle.trim();
    if (!course || !title) return;
    const isNew = !courseId || courseId.startsWith('new');
    try {
      if (!isNew && title !== (course.title || course.name)) {
        await updateCourseDetails(courseId, { title });
      }
      setCourse({
        ...course,
        title,
        name: title,
        audience: editAudience,
      });
      setIsEditModalOpen(false);
      setToastSeverity('success');
      setToastMessage(t('COURSES.DETAIL.SAVED', 'Saved'));
    } catch (err: any) {
      console.error('Failed to update course details:', err);
      setToastSeverity('error');
      setToastMessage(err?.response?.data?.params?.errmsg || err?.message || 'Failed to update course details.');
    }
  };

  const handleUpdateCourseStatus = async (status: 'draft' | 'published') => {
    if (!courseId) return;
    setActionLoading(true);
    setActionType(status);
    try {
      // Call API: PATCH or PUT /lms-service/v1/courses/{courseId} with { status }
      await updateCourseStatus(courseId, status);
      if (course) {
        setCourse({
          ...course,
          status,
        });
      }
      setToastSeverity('success');
      setToastMessage(
        status === 'draft'
          ? 'Course saved as draft successfully!'
          : (t('COURSES.DETAIL.PUBLISH_SUCCESS') || 'Course published successfully!')
      );
    } catch (err: any) {
      console.error('Error updating course status:', err);
      if (course) {
        setCourse({
          ...course,
          status,
        });
      }
      setToastSeverity(err?.response?.status === 401 ? 'info' : 'error');
      setToastMessage(
        err?.response?.status === 401
          ? `Status updated locally to ${status} (API token unauthorized).`
          : (err?.response?.data?.params?.errmsg || err?.message || 'Failed to update course status.')
      );
    } finally {
      setActionLoading(false);
      setActionType(null);
    }
  };

  // Assessment lessons carry the test id (media.source); the preview modal loads the questions itself
  const openLessonPreview = (unit: any, courseTitle: string) => {
 setPreviewItem(toLessonPreview(unit, `${courseTitle} · ${t('COURSES.DETAIL.LESSON')}`, formatMinutes(unit.idealTime)));
  };

  const handleConfirmDeleteLesson = async () => {
    if (!lessonToDelete) return;
    setDeletingLesson(true);
    try {
      await deleteLmsLesson(lessonToDelete.id, localStorage.getItem('userId') || '');
      setSections((prev) =>
        prev.map((s) => ({
          ...s,
          children: (s.children || []).filter((l: any) => (l.lessonId || l.identifier) !== lessonToDelete.id),
        }))
      );
      setToastSeverity('success');
      setToastMessage(t('COURSES.DETAIL.LESSON_DELETED', 'Lesson deleted'));
      setLessonToDelete(null);
    } catch (err: any) {
      setToastSeverity('error');
      setToastMessage(err?.response?.data?.params?.errmsg || err?.message || 'Failed to delete the lesson.');
    } finally {
      setDeletingLesson(false);
    }
  };

  // Section (or course-level item) awaiting delete confirmation; the LMS archives it with its lessons
  const [sectionToDelete, setSectionToDelete] = useState<{ id: string; name: string; kind?: CourseItemKind } | null>(
    null
  );
  const [deletingSection, setDeletingSection] = useState(false);

  const handleDeleteSection = (section: CourseHierarchyChild, kind?: CourseItemKind) => {
    setSectionToDelete({ id: (section as any).moduleId || section.identifier, name: section.name, kind });
  };

  const handleConfirmDeleteSection = async () => {
    if (!sectionToDelete) return;
    const target = sectionToDelete;
    setDeletingSection(true);
    try {
      const userId = localStorage.getItem('userId') || '';
      // The LMS archives only the module's own lessons, so its sub-sections are deleted first
      const subSections = sections.find((s) => ((s as any).moduleId || s.identifier) === target.id)?.subSections || [];
      for (const sub of subSections) {
        if (isLmsId(sub.moduleId)) await deleteModule(sub.moduleId, userId);
      }
      if (isLmsId(target.id)) await deleteModule(target.id, userId);
      if (target.kind) await setCourseItem(courseId, target.kind, null);
      setToastSeverity('success');
      setToastMessage(t('COURSE_ITEMS.SECTION_DELETED', { name: target.name }));
      setSectionToDelete(null);
    } catch (err: any) {
      setToastSeverity('error');
      setToastMessage(err?.response?.data?.params?.errmsg || err?.message || t('COURSE_ITEMS.SECTION_DELETE_ERROR'));
    } finally {
      setDeletingSection(false);
      fetchHierarchy();
    }
  };

  // Objectives / Summary / FAQ open the section editor with that one block; the Assessment opens the builder
  const handleAddCourseItem = (kind: CourseItemKind) => {
    if (kind === 'assessment') {
      router.push({ pathname: '/content/create-assessment', query: { courseId: id, courseItem: 'assessment' } });
      return;
    }
    const basePath = router.asPath.startsWith('/courses') ? '/courses' : '/content/courses';
    router.push(`${basePath}/${courseId}/sections/create?courseItem=${kind}`);
  };

  // Objectives / Summary / FAQ / Assessment blocks found in sections, offered as course-level items
  const plannedMoves: CourseItemMove[] = loading ? [] : planCourseItemMoves(sections, courseItems);
  const [movesDialogOpen, setMovesDialogOpen] = useState(false);
  const [applyingMoves, setApplyingMoves] = useState(false);

  const handleApplyMoves = async () => {
    setApplyingMoves(true);
    try {
      await applyCourseItemMoves(courseId, plannedMoves);
      setToastSeverity('success');
      setToastMessage(t('COURSE_ITEMS.MOVED'));
      setMovesDialogOpen(false);
    } catch (err: any) {
      console.error('Failed to move blocks into course-level items:', err);
      setToastSeverity('error');
      setToastMessage(err?.response?.data?.params?.errmsg || err?.message || t('COURSE_ITEMS.MOVE_ERROR'));
    } finally {
      setApplyingMoves(false);
      fetchHierarchy();
    }
  };

  const parsedName = parseCourseName(course?.name || '');
  const courseCode = parsedName.code || t('COURSES.DEFAULT_COURSE_CODE');
  const cleanTitle = parsedName.title || course?.name || t('COURSES.DEFAULT_COURSE_TITLE');
  const audienceText =
    Array.isArray(course?.audience)
      ? course.audience.join(', ')
      : course?.audience || t('COURSES.DETAIL.DEFAULT_AUDIENCE');
  const languageText = t(courseLanguageLabelKey(course?.languageCode));
  const totalLessons = sections.reduce(
    (acc, s) =>
      acc + (s.children?.length || 0) + (s.subSections || []).reduce((n, sub) => n + (sub.children?.length || 0), 0),
    0
  );

  const formatMinutes = (minutes?: number | null) =>
    minutes ? t('COURSES.DURATION_MIN', { count: minutes }) : undefined;

  const handlePreviewCourse = () => {
    const basePath = router.asPath.startsWith('/courses') ? '/courses' : '/content/courses';
    router.push(`${basePath}/${courseId}/preview`);
  };

  const handleAddSection = () => {
    const basePath = router.asPath.startsWith('/courses') ? '/courses' : '/content/courses';
    router.push(`${basePath}/${courseId}/sections/create`);
  };

  // "Add sub-section": the section editor opens a new sub-section (1.a, 1.b…) under this section
  const handleAddSubSection = (section: CourseHierarchyChild) => {
    const parentId = (section as any).moduleId || section.identifier;
    const basePath = router.asPath.startsWith('/courses') ? '/courses' : '/content/courses';
    router.push(`${basePath}/${courseId}/sections/create?parentId=${encodeURIComponent(parentId)}`);
  };

  // Move a sub-section within its section: PATCH /lms-service/v1/modules/:moduleId { ordering }
  const handleMoveSubSection = (section: CourseHierarchyChild, index: number, direction: 'up' | 'down') => {
    const moved = swapItems(section.subSections || [], index, direction);
    if (!moved || reordering) return;
    const withSubs = (subSections: CourseHierarchyChild[]) =>
      sections.map((s) => (s.identifier === section.identifier ? { ...s, subSections } : s));
    runReorder(withSubs(moved), async () =>
      withSubs(await saveOrdering(moved, (s) => s.moduleId, (id, ordering) => updateModule(id, { ordering })))
    );
  };

  // Opens the section editor (the same page as "Add Module / Section") on this module
  const handleEditSection = (section: CourseHierarchyChild) => {
    const moduleId = (section as any).moduleId || section.identifier;
    const basePath = router.asPath.startsWith('/courses') ? '/courses' : '/content/courses';
    router.push(`${basePath}/${courseId}/sections/create?moduleId=${encodeURIComponent(moduleId)}`);
  };

  const renderSectionList = () => {
    if (loading) {
      return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {SECTION_SKELETON_KEYS.map((skeletonKey) => (
            <Skeleton key={skeletonKey} variant="rectangular" height={72} sx={{ borderRadius: '10px' }} />
          ))}
        </Box>
      );
    }

    if (otherSections.length === 0) {
      return (
        <Paper elevation={0} sx={{ ...CARD_SX, p: 4, textAlign: 'center' }}>
          <Typography variant="body1" sx={{ color: NEUTRAL.muted }}>
            {t('COURSES.DETAIL.NO_SECTIONS')}
          </Typography>
        </Paper>
      );
    }

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {otherSections.map((section, idx) => {
          const isExpanded = expandedSection === section.identifier;
          const sectionIndex = sections.indexOf(section);
          const childUnits = section.children || [];

          return (
            <Box
              key={section.identifier}
              sx={{
                display: 'flex',
                gap: 1.5,
                alignItems: 'flex-start',
              }}
            >
              {/* Reorder Buttons (Up & Down) */}
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, pt: 0.8 }}>
                <IconButton
                  size="small"
                  aria-label={t('COURSES.DETAIL.MOVE_SECTION_UP', { position: idx + 1 })}
                  disabled={idx === 0 || reordering}
                  onClick={() => handleMoveSection(idx, 'up')}
                  sx={REORDER_BUTTON_SX}
                >
                  <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={t('COURSES.DETAIL.MOVE_SECTION_DOWN', { position: idx + 1 })}
                  disabled={idx === otherSections.length - 1 || reordering}
                  onClick={() => handleMoveSection(idx, 'down')}
                  sx={REORDER_BUTTON_SX}
                >
                  <KeyboardArrowDownIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Box>

              {/* Section Card */}
              <Paper
                elevation={0}
                sx={{
                  ...CARD_SX,
                  flexGrow: 1,
                  transition: 'box-shadow 0.2s',
                  '&:hover': { boxShadow: '0 2px 8px rgba(0,0,0,0.06)' },
                }}
              >
                <Box
                  sx={{
                    p: '14px 18px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 2,
                    cursor: 'pointer',
                  }}
                  onClick={() => handleToggleExpand(section.identifier)}
                >
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Typography sx={{ fontSize: '15px', fontWeight: 600, color: NEUTRAL.ink }}>
                      {section.name}
                    </Typography>
                    <Typography sx={{ fontSize: '13px', color: NEUTRAL.muted }}>
                      {section.duration ? `${t('COURSES.DURATION_MIN', { count: Number(section.duration) })} · ` : ''}
                      {getSectionSummary(section, t)}
                      {section.subSections?.length
                        ? ` · ${t('SUB_SECTIONS.COUNT', { count: section.subSections.length })}`
                        : ''}
                    </Typography>
                  </Box>

                  <Box sx={{ display: 'flex', gap: 1.2, alignItems: 'center' }}>
                    <Chip
                      label={section.status === 'published' || !section.status ? t('COMMON.ACTIVE') : section.status}
                      size="small"
                      sx={{
                        backgroundColor: '#DCFCE7',
                        color: '#15803D',
                        border: '1px solid #86EFAC',
                        fontWeight: 600,
                        fontSize: '11px',
                        height: 22,
                      }}
                    />
                    <Tooltip title={t('COURSES.DETAIL.EDIT_CONTENT')}>
                      <IconButton
                        size="small"
                        aria-label={t('COURSES.DETAIL.EDIT_CONTENT')}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditSection(section);
                        }}
                        sx={{
                          color: NEUTRAL.muted,
                          '&:hover': { color: 'primary.main' },
                        }}
                      >
                        <EditOutlinedIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t('COMMON.DELETE')}>
                      <IconButton
                        size="small"
                        aria-label={t('COMMON.DELETE')}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSection(section);
                        }}
                        sx={{
                          color: '#BA1A1A',
                          '&:hover': { backgroundColor: '#FEE2E2' },
                        }}
                      >
                        <DeleteOutlineIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </Tooltip>
                    <IconButton
                      size="small"
                      aria-label={isExpanded ? t('COURSES.DETAIL.COLLAPSE') : t('COURSES.DETAIL.EXPAND')}
                      sx={{ color: NEUTRAL.subtle }}
                    >
                      {isExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    </IconButton>
                  </Box>
                </Box>

                {/* Expandable Child Units */}
                <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                  <Box sx={{ backgroundColor: '#F9FAFB', borderTop: `1px solid ${NEUTRAL.divider}`, p: 2 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: NEUTRAL.muted,
                        letterSpacing: '0.5px',
                        display: 'block',
                        mb: 1,
                      }}
                    >
                      {t('COURSES.DETAIL.MODULE_LESSONS_HEADING', { count: childUnits.length })}
                    </Typography>
                    {childUnits.length === 0 ? (
                      <Typography variant="body2" sx={{ color: NEUTRAL.subtle, fontSize: '13px' }}>
                        {t('COURSES.DETAIL.NO_LESSONS')}
                      </Typography>
                    ) : (
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {childUnits.map((unit, uIdx) => (
                          <Box
                            key={unit.identifier || uIdx}
                            sx={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              p: 1.2,
                              px: 2,
                              borderRadius: '6px',
                              backgroundColor: 'background.paper',
                              border: '1px solid #E5E7EB',
                            }}
                          >
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                              {getLessonIcon(unit.format, unit.subFormat)}
                              <Box>
                                <Typography sx={{ fontSize: '13px', fontWeight: 600, color: NEUTRAL.ink }}>
                                  {unit.name}
                                </Typography>
                                <Typography sx={{ fontSize: '11px', color: NEUTRAL.muted }}>
                                  {getUnitFormatLabel(unit, t)}
                                  {unit.idealTime ? ` · ${t('COURSES.DURATION_MIN', { count: unit.idealTime })}` : ''}
                                  {unit.totalMarks
                                    ? ` · ${t('COURSES.DETAIL.MARKS', { passing: unit.passingMarks || 0, total: unit.totalMarks })}`
                                    : ''}
                                </Typography>
                              </Box>
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              {childUnits.length > 1 && (
                                <>
                                  <IconButton
                                    size="small"
                                    aria-label={t('COURSES.DETAIL.MOVE_LESSON_UP', 'Move lesson up')}
                                    disabled={uIdx === 0 || reordering}
                                    onClick={() => handleMoveLesson(sectionIndex, uIdx, 'up')}
                                    sx={REORDER_BUTTON_SX}
                                  >
                                    <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                  <IconButton
                                    size="small"
                                    aria-label={t('COURSES.DETAIL.MOVE_LESSON_DOWN', 'Move lesson down')}
                                    disabled={uIdx === childUnits.length - 1 || reordering}
                                    onClick={() => handleMoveLesson(sectionIndex, uIdx, 'down')}
                                    sx={REORDER_BUTTON_SX}
                                  >
                                    <KeyboardArrowDownIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                </>
                              )}
                              <Chip
                                label={unit.status || t('COMMON.ACTIVE')}
                                size="small"
                                sx={{
                                  backgroundColor: '#F3F4F6',
                                  color: '#4B5563',
                                  fontSize: '10px',
                                  height: 20,
                                }}
                              />
                              <Tooltip title={t('COURSES.DETAIL.PREVIEW_LESSON')}>
                                <IconButton
                                  size="small"
                                  aria-label={t('COURSES.DETAIL.PREVIEW_LESSON')}
                                  onClick={() => openLessonPreview(unit, cleanTitle)}
                                  sx={{
                                    color: NEUTRAL.muted,
                                    width: 28,
                                    height: 28,
                                    '&:hover': {
                                      backgroundColor: BRAND.primarySoft,
                                      color: 'primary.main',
                                    },
                                  }}
                                >
                                  <VisibilityOutlinedIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              </Tooltip>
                              {unit.lessonId && (
                                <Tooltip title={t('COMMON.DELETE')}>
                                  <IconButton
                                    size="small"
                                    aria-label={t('COMMON.DELETE')}
                                    onClick={() => setLessonToDelete({ id: unit.lessonId, name: unit.name })}
                                    sx={{
                                      color: '#BA1A1A',
                                      width: 28,
                                      height: 28,
                                      '&:hover': { backgroundColor: '#FEE2E2' },
                                    }}
                                  >
                                    <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                </Tooltip>
                              )}
                            </Box>
                          </Box>
                        ))}
                      </Box>
                    )}

                    {/* Sub-sections (1.a, 1.b…): learners get them after the section's own lessons, in this order */}
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2, mb: 1 }}>
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 700, textTransform: 'uppercase', color: NEUTRAL.muted, letterSpacing: '0.5px' }}
                      >
                        {t('SUB_SECTIONS.HEADING', { count: section.subSections?.length || 0 })}
                      </Typography>
                      {isLmsId((section as any).moduleId) && (
                        <CommonButton
                          variant="outlined"
                          size="small"
                          onClick={() => handleAddSubSection(section)}
                          sx={{ ...SMALL_OUTLINED_BUTTON_SX, py: 0.3 }}
                        >
                          {t('SUB_SECTIONS.ADD_TO', { name: section.name })}
                        </CommonButton>
                      )}
                    </Box>
                    {(section.subSections || []).length === 0 ? (
                      <Typography variant="body2" sx={{ color: NEUTRAL.subtle, fontSize: '13px' }}>
                        {t('SUB_SECTIONS.NONE')}
                      </Typography>
                    ) : (
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {(section.subSections || []).map((sub, sIdx, subs) => (
                          <Box
                            key={sub.identifier}
                            sx={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 1,
                              p: 1.2,
                              px: 2,
                              borderRadius: '6px',
                              backgroundColor: 'background.paper',
                              border: '1px solid #E5E7EB',
                              borderLeft: `3px solid ${BRAND.primary}`,
                            }}
                          >
                            <Box sx={{ minWidth: 0 }}>
                              <Typography sx={{ fontSize: '13px', fontWeight: 600, color: NEUTRAL.ink }}>
                                {subSectionPrefix(String(idx + 1), sIdx)} · {sub.name}
                              </Typography>
                              <Typography sx={{ fontSize: '11px', color: NEUTRAL.muted }}>
                                {sub.status === 'unpublished' ? `${t('COURSE_ITEMS.NOT_PUBLISHED')} · ` : ''}
                                {getSectionSummary(sub, t)}
                              </Typography>
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                              {subs.length > 1 && (
                                <>
                                  <IconButton
                                    size="small"
                                    aria-label={t('SUB_SECTIONS.MOVE_UP')}
                                    disabled={sIdx === 0 || reordering}
                                    onClick={() => handleMoveSubSection(section, sIdx, 'up')}
                                    sx={REORDER_BUTTON_SX}
                                  >
                                    <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                  <IconButton
                                    size="small"
                                    aria-label={t('SUB_SECTIONS.MOVE_DOWN')}
                                    disabled={sIdx === subs.length - 1 || reordering}
                                    onClick={() => handleMoveSubSection(section, sIdx, 'down')}
                                    sx={REORDER_BUTTON_SX}
                                  >
                                    <KeyboardArrowDownIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                </>
                              )}
                              <Tooltip title={t('COURSES.DETAIL.EDIT_CONTENT')}>
                                <IconButton
                                  size="small"
                                  aria-label={t('COURSES.DETAIL.EDIT_CONTENT')}
                                  onClick={() => handleEditSection(sub)}
                                  sx={{ color: NEUTRAL.muted, '&:hover': { color: 'primary.main' } }}
                                >
                                  <EditOutlinedIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={t('COMMON.DELETE')}>
                                <IconButton
                                  size="small"
                                  aria-label={t('COMMON.DELETE')}
                                  onClick={() => handleDeleteSection(sub)}
                                  sx={{ color: '#BA1A1A', '&:hover': { backgroundColor: '#FEE2E2' } }}
                                >
                                  <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              </Tooltip>
                            </Box>
                          </Box>
                        ))}
                      </Box>
                    )}
                  </Box>
                </Collapse>
              </Paper>
            </Box>
          );
        })}
      </Box>
    );
  };

  return (
    <Box sx={{ py: 1, backgroundColor: NEUTRAL.hover, minHeight: 'calc(100vh - 120px)', m: -2, p: 3 }}>
      {/* Breadcrumb Navigation */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2.5 }}>
        <Link href="/content/courses" style={{ textDecoration: 'none' }}>
          <Typography variant="body2" sx={BREADCRUMB_LINK_SX}>
            {t('COURSES.BREADCRUMB_LEARNING')}
          </Typography>
        </Link>
        <Typography variant="body2" sx={{ color: NEUTRAL.subtle, fontSize: '13px' }}>
          /
        </Typography>
        <Link href="/content/courses" style={{ textDecoration: 'none' }}>
          <Typography variant="body2" sx={BREADCRUMB_LINK_SX}>
            {t('COURSES.BREADCRUMB_COURSES')}
          </Typography>
        </Link>
        <Typography variant="body2" sx={{ color: NEUTRAL.subtle, fontSize: '13px' }}>
          /
        </Typography>
        <Typography variant="body2" sx={{ color: NEUTRAL.ink, fontSize: '13px', fontWeight: 600 }}>
          {courseCode} · {cleanTitle}
        </Typography>
      </Box>

      {errorKey && (
        <Alert severity="error" sx={{ mb: 3 }} onClose={() => setErrorKey(null)}>
          {t(errorKey)}
        </Alert>
      )}

      {/* Header Bar */}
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
        <Box sx={{ maxWidth: '70%' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, flexWrap: 'wrap', mb: 0.8 }}>
            <Typography variant="h4" sx={{ fontWeight: 700, color: 'text.primary', fontSize: '26px' }}>
              {loading ? <Skeleton width={320} /> : cleanTitle}
            </Typography>

            {!loading && (
              <>
                <Chip
                  label={courseCode}
                  size="small"
                  sx={{
                    fontWeight: 600,
                    fontSize: '12px',
                    backgroundColor: 'background.paper',
                    border: `1px solid ${NEUTRAL.border}`,
                    color: NEUTRAL.ink,
                    height: 24,
                  }}
                />
                <LifecycleChip state={course?.status || 'published'} />
              </>
            )}
          </Box>

          <Typography variant="body2" sx={{ color: NEUTRAL.muted, fontSize: '14px' }}>
            {loading ? (
              <Skeleton width={260} />
            ) : (
              t('COURSES.DETAIL.META', {
                audience: audienceText,
                language: languageText,
                count: sections.length,
              })
            )}
          </Typography>
        </Box>

        {/* Action Buttons: Edit, Preview, Save (draft), Publish Changes (published) */}
        <Box sx={{ display: 'flex', gap: 1.2, alignItems: 'center', flexWrap: 'wrap' }}>
          {isLmsId(courseId) && (
            <CommonButton
              variant="outlined"
              startIcon={<DeleteOutlineIcon fontSize="small" />}
              onClick={() => setDeleteCourseOpen(true)}
              sx={{ color: '#BA1A1A', borderColor: '#F3B4B4', '&:hover': { backgroundColor: '#FEE2E2', borderColor: '#BA1A1A' } }}
            >
              {t('COURSE_DELETE.ACTION')}
            </CommonButton>
          )}
          <CommonButton variant="outlined" onClick={() => setIsEditModalOpen(true)}>
            {t('COURSES.EDIT_DETAILS')}
          </CommonButton>

          <CommonButton
            variant="outlined"
            startIcon={<VisibilityOutlinedIcon fontSize="small" />}
            onClick={handlePreviewCourse}
          >
            {t('COURSES.DETAIL.PREVIEW')}
          </CommonButton>

          <CommonButton
            variant="outlined"
            onClick={() => handleUpdateCourseStatus('draft')}
            disabled={actionLoading}
          >
            {actionLoading && actionType === 'draft' ? (
              <CircularProgress size={16} sx={{ mr: 1, color: '#1F1E1C' }} />
            ) : null}
            {t('COMMON.SAVE') || 'Save'}
          </CommonButton>

          <CommonButton
            variant="primary"
            onClick={() => handleUpdateCourseStatus('published')}
            disabled={actionLoading}
          >
            {actionLoading && actionType === 'published' ? (
              <CircularProgress size={16} color="inherit" sx={{ mr: 1 }} />
            ) : null}
            {t('COURSES.DETAIL.PUBLISH_CHANGES')}
          </CommonButton>
        </Box>
      </Box>

      {/* Main Grid: Left Column 2/3, Right Column 1/3 */}
      <Grid container spacing={3}>
        {/* Left Column (Sections & Course-level items) */}
        <Grid item xs={12} md={8}>
          {/* Sections Header */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Typography variant="h6" sx={{ fontSize: '17px', fontWeight: 600, color: NEUTRAL.ink }}>
              {t('COURSES.DETAIL.SECTIONS')}
            </Typography>
            <CommonButton variant="outlined" size="small" onClick={handleAddSection} sx={SMALL_OUTLINED_BUTTON_SX}>
              {t('COURSES.DETAIL.ADD_SECTION')}
            </CommonButton>
          </Box>

          {/* Old course objectives (course details) that are not an Objectives block yet */}
          {!loading && readLegacyObjectives(course).length > 0 && !hasObjectivesBlock(sections) && !courseItems.objectives && (
            <Alert
              severity="info"
              sx={{ mb: 2, alignItems: 'center' }}
              action={
                <CommonButton
                  variant="outlined"
                  size="small"
                  disabled={addingObjectives}
                  onClick={handleAddObjectivesSection}
                  sx={{ ...SMALL_OUTLINED_BUTTON_SX, whiteSpace: 'nowrap' }}
                >
                  {addingObjectives && <CircularProgress size={14} sx={{ mr: 1 }} />}
                  {t('SECTION_BLOCKS.ADD_OBJECTIVES_SECTION')}
                </CommonButton>
              }
            >
              {t('SECTION_BLOCKS.OBJECTIVES_NOTICE', { count: readLegacyObjectives(course).length })}
            </Alert>
          )}

          {/* Section List */}
          {renderSectionList()}

          {/* Course-level items */}
          <Box sx={{ mt: 3.5, mb: 1.5 }}>
            <Typography variant="h6" sx={{ fontSize: '17px', fontWeight: 600, color: NEUTRAL.ink }}>
              {t('COURSES.DETAIL.COURSE_LEVEL_ITEMS')}
            </Typography>
          </Box>

          {/* Objectives / Summary / FAQ / Assessment blocks still inside sections */}
          {plannedMoves.length > 0 && (
            <Alert
              severity="info"
              sx={{ mb: 2, alignItems: 'center' }}
              action={
                <CommonButton
                  variant="outlined"
                  size="small"
                  onClick={() => setMovesDialogOpen(true)}
                  sx={{ ...SMALL_OUTLINED_BUTTON_SX, whiteSpace: 'nowrap' }}
                >
                  {t('COURSE_ITEMS.MOVE_BUTTON')}
                </CommonButton>
              }
            >
              {t('COURSE_ITEMS.MOVE_NOTICE', {
                items: plannedMoves.map((m) => t(itemKey(m.kind))).join(', '),
              })}
            </Alert>
          )}

          {/* One of each per course, in fixed places for learners: Objectives first; Summary, FAQ, Assessment last */}
          <Paper elevation={0} sx={CARD_SX}>
            {COURSE_ITEM_KINDS.map((kind, kIdx) => {
              const section = courseItems[kind];
              return (
                <Box
                  key={kind}
                  sx={{ ...COURSE_ITEM_ROW_SX, borderTop: kIdx > 0 ? `1px solid ${NEUTRAL.divider}` : 'none' }}
                >
                  <Box sx={{ minWidth: 0, flex: '1 1 260px' }}>
                    <Typography sx={{ fontSize: '14px', color: NEUTRAL.ink, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                      <strong style={{ fontWeight: 600 }}>{t(itemKey(kind))}</strong>
                      <span style={{ color: NEUTRAL.muted }}>· {t(itemKey(kind, '_PLACE'))}</span>
                    </Typography>
                    <Typography sx={{ fontSize: '12px', color: NEUTRAL.muted, mt: 0.3 }}>
                      {section
                        ? `${section.name}${section.status === 'unpublished' ? ` · ${t('COURSE_ITEMS.NOT_PUBLISHED')}` : ''} · ${getSectionSummary(section, t)}`
                        : t('COURSE_ITEMS.NOT_ADDED')}
                    </Typography>
                  </Box>
                  {section ? (
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      <Tooltip title={t('COURSES.DETAIL.EDIT_CONTENT')}>
                        <IconButton
                          size="small"
                          aria-label={t('COURSES.DETAIL.EDIT_CONTENT')}
                          onClick={() => handleEditSection(section)}
                          sx={{ color: NEUTRAL.muted, '&:hover': { color: 'primary.main' } }}
                        >
                          <EditOutlinedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={t('COMMON.DELETE')}>
                        <IconButton
                          size="small"
                          aria-label={t('COMMON.DELETE')}
                          onClick={() => handleDeleteSection(section, kind)}
                          sx={{ color: '#BA1A1A', '&:hover': { backgroundColor: '#FEE2E2' } }}
                        >
                          <DeleteOutlineIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  ) : (
                    <CommonButton
                      variant="outlined"
                      size="small"
                      sx={{ ...SMALL_OUTLINED_BUTTON_SX, py: 0.4 }}
                      disabled={!isLmsId(courseId)}
                      onClick={() => handleAddCourseItem(kind)}
                    >
                      {t(itemKey(kind, '_ADD'))}
                    </CommonButton>
                  )}
                </Box>
              );
            })}
          </Paper>
        </Grid>

        {/* Right Column (Publishing & Used in learning paths) */}
        <Grid item xs={12} md={4}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            {/* Publishing Card */}
            <Paper elevation={0} sx={CARD_SX}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  p: '14px 20px',
                  borderBottom: `1px solid ${NEUTRAL.divider}`,
                }}
              >
                <Typography sx={{ fontSize: '15px', fontWeight: 600, color: NEUTRAL.ink }}>
                  {t('COURSES.DETAIL.PUBLISHING')}
                </Typography>
              </Box>

              <Box sx={{ p: '16px 20px', display: 'flex', flexDirection: 'column', gap: 1.5, fontSize: '14px' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>
                    {t('COMMON.STATUS')}
                  </Typography>
                  <LifecycleChip state={course?.status || 'published'} />
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>
                    {t('COURSES.DETAIL.MODULES')}
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: NEUTRAL.ink }}>
                    {t('COURSES.MODULES_COUNT', { count: sections.length })}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>
                    {t('COURSES.DETAIL.TOTAL_LESSONS')}
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: NEUTRAL.ink }}>
                    {t('COURSES.DETAIL.LESSONS_COUNT', { count: totalLessons })}
                  </Typography>
                </Box>
              </Box>
            </Paper>

            {/* Task 36: English / Hindi / Marathi versions of this course */}
            {courseId && !courseId.startsWith('new') && (
              <CourseVersionsCard
                courseId={courseId}
                courseTitle={course?.title || ''}
                onMessage={(severity, message) => {
                  setToastSeverity(severity);
                  setToastMessage(message);
                }}
              />
            )}
            {/* Used in learning paths Card */}
            <Paper elevation={0} sx={CARD_SX}>
              <Box sx={{ p: '14px 20px', borderBottom: `1px solid ${NEUTRAL.divider}` }}>
                <Typography sx={{ fontSize: '15px', fontWeight: 600, color: NEUTRAL.ink }}>
                  {t('COURSES.DETAIL.USED_IN_LEARNING_PATHS')}
                </Typography>
              </Box>

              <Box sx={{ p: '16px 20px', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                {coursePath ? (
                  <>
                    <Typography
                      sx={{
                        fontSize: '14px',
                        fontWeight: 600,
                        color: NEUTRAL.ink,
                        cursor: 'pointer',
                        '&:hover': { color: 'primary.main', textDecoration: 'underline' },
                      }}
                      onClick={() => router.push(`/learning-paths/builder?id=${coursePath.id}`)}
                    >
                      {coursePath.name}
                    </Typography>
                    <Typography variant="caption" sx={{ color: NEUTRAL.muted }}>
                      {t('COURSES.DETAIL.STEP_OF', { step: coursePath.step, total: coursePath.total })}
                    </Typography>
                  </>
                ) : (
                  <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>
                    Not used in any learning path yet.
                  </Typography>
                )}
              </Box>
            </Paper>
          </Box>
        </Grid>
      </Grid>

      <DeleteCourseDialog
        course={deleteCourseOpen ? { id: courseId, title: course?.title || course?.name || '' } : null}
        onClose={() => setDeleteCourseOpen(false)}
        onDeleted={() => {
          setDeleteCourseOpen(false);
          router.push(router.asPath.startsWith('/courses') ? '/courses' : '/content/courses');
        }}
      />

      {/* Delete section / course-level item confirmation */}
      <CommonDialog
        open={Boolean(sectionToDelete)}
        onClose={() => !deletingSection && setSectionToDelete(null)}
        title={t('COMMON.CONFIRM_DELETE', 'Confirm Delete')}
        onConfirm={handleConfirmDeleteSection}
        confirmLabel={t('COMMON.DELETE')}
        loading={deletingSection}
        maxWidth="xs"
      >
        <Typography variant="body2">{t('COURSE_ITEMS.DELETE_SECTION_CONFIRM', { name: sectionToDelete?.name })}</Typography>
      </CommonDialog>

      {/* Move Objectives / Summary / FAQ / Assessment blocks into course-level items */}
      <CommonDialog
        open={movesDialogOpen}
        onClose={() => !applyingMoves && setMovesDialogOpen(false)}
        title={t('COURSE_ITEMS.MOVE_TITLE')}
        onConfirm={handleApplyMoves}
        confirmLabel={t('COURSE_ITEMS.MOVE_BUTTON')}
        loading={applyingMoves}
        maxWidth="sm"
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {plannedMoves.map((m) => (
            <Typography key={m.kind} variant="body2">
              <strong>{t(itemKey(m.kind))}</strong>
              {': '}
              {m.newSection
                ? t('COURSE_ITEMS.MOVE_NEW', {
                    blocks: m.lessons.map((l) => l.name).join(', '),
                    from: m.fromSection.name,
                    to: COURSE_ITEM_SECTION_TITLES[m.kind],
                  })
                : t('COURSE_ITEMS.MOVE_KEEP', { section: m.fromSection.name })}
            </Typography>
          ))}
          <Typography variant="body2" sx={{ color: NEUTRAL.muted, mt: 1 }}>
            {t('COURSE_ITEMS.MOVE_NOTE')}
          </Typography>
        </Box>
      </CommonDialog>

      {/* Delete lesson confirmation */}
      <CommonDialog
        open={Boolean(lessonToDelete)}
        onClose={() => !deletingLesson && setLessonToDelete(null)}
        title={t('COMMON.CONFIRM_DELETE', 'Confirm Delete')}
        onConfirm={handleConfirmDeleteLesson}
        confirmLabel={t('COMMON.DELETE')}
        loading={deletingLesson}
        maxWidth="xs"
      >
        <Typography variant="body2">
          {t('COURSES.DETAIL.DELETE_LESSON_CONFIRM', 'Delete the lesson "{{name}}"? This cannot be undone.', {
            name: lessonToDelete?.name,
          })}
        </Typography>
      </CommonDialog>

      {/* Edit Details Dialog */}
      <CommonDialog
        open={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title={t('COURSES.DETAIL.EDIT_DIALOG_TITLE')}
        onConfirm={handleSaveEditCourse}
        confirmLabel={t('COMMON.SAVE_CHANGES')}
        maxWidth="sm"
        paperMaxWidth="600px"
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          <CommonTextField
            id="edit-course-name"
            label={t('COURSES.DETAIL.COURSE_NAME')}
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
          />
          <CommonTextField
            id="edit-course-audience"
            label={t('COURSES.DETAIL.TARGET_AUDIENCE')}
            value={editAudience}
            onChange={(e) => setEditAudience(e.target.value)}
          />
        </Box>
      </CommonDialog>

      {/* Native In-App Content Preview Modal (No MFE required) */}
      <ContentPreviewModal
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        content={previewItem}
      />

      {/* Snackbar notification */}
      <Snackbar
        open={Boolean(toastMessage)}
        autoHideDuration={3000}
        onClose={() => setToastMessage(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={toastSeverity} sx={{ width: '100%', boxShadow: 3 }}>
          {toastMessage}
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
