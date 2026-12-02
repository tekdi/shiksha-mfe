import { isValidMinutes, sanitizeMinutes, MINUTES_ERROR, MINUTES_MAX_DIGITS } from '@/utils/minutesInput';
import RichTextField from '@/components/content/RichTextField';
import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import {
  Box,
  Typography,
  Paper,
  Grid,
  Alert,
  CircularProgress,
  Autocomplete,
  TextField
} from '@mui/material';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../../next-i18next.config.js';
import CommonButton from '@/components/common/CommonButton';
import DraftRestoredBanner from '@/components/common/DraftRestoredBanner';
import useFormDraft from '@/hooks/useFormDraft';
import CommonTextField from '@/components/common/CommonTextField';
import CommonRadioGroup from '@/components/common/CommonRadioGroup';
import FieldLabel from '@/components/common/FieldLabel';
import { BRAND, NEUTRAL } from '@/styles/customTheme';
import {
  createCourse,
  CreateCoursePayload,
  COURSE_LANGUAGE_OPTIONS,
  CourseItem,
  CourseLanguageCode,
  courseLanguageLabelKey,
  getCourseList,
  linkCourseTranslation,
} from '@/services/CourseService';


const COURSES_LIST_PATH = '/content/courses';
const DEFAULT_COHORT_ID = '8f6156bc-e298-41e7-a3f1-f4d4d23e51a7';


const LANGUAGE_OPTIONS = COURSE_LANGUAGE_OPTIONS.map((o) => ({ value: o.code, labelKey: o.labelKey }));

const CARD_SX = {
  border: `1px solid ${NEUTRAL.border}`,
  borderRadius: '10px',
  backgroundColor: 'background.paper',
  overflow: 'hidden',
};

const CARD_HEADER_SX = {
  px: 2.5,
  py: 1.8,
  borderBottom: `1px solid ${NEUTRAL.divider}`,
};

const CARD_TITLE_SX = { fontSize: '15px', fontWeight: 600, color: NEUTRAL.ink };

// Starting values of the form; a draft is kept only once something differs from these
const COURSE_FORM_DEFAULTS = {
  courseName: '',
  shortDescription: 'Description',
  targetAudience: '',
  learningDuration: '45',
  assessmentDuration: '15',
  deliveryMode: 'Online learning via LMS',
  introduction: '',
  language: '' as CourseLanguageCode | '',
  versionOf: null as CourseItem | null,
};

export default function CreateCoursePage() {
  const router = useRouter();
  const { t } = useTranslation();

  // Form States matching Prototype
  const [courseName, setCourseName] = useState<string>('');
  const [shortDescription, setShortDescription] = useState<string>('Description');
  const [targetAudience, setTargetAudience] = useState<string>(
    ''
  );
  const [learningDuration, setLearningDuration] = useState<string>('45');
  const [assessmentDuration, setAssessmentDuration] = useState<string>('15');
  const [deliveryMode, setDeliveryMode] = useState<string>('Online learning via LMS');
  const [introduction, setIntroduction] = useState<string>(
    ''
  );
  // Fixed text shown to admins, not editable
  const howItWorks =
    'Complete each section and pass its assessment. Score 70% or above on the final assessment to progress to the next course…';
  // Language state (single select)
  // Language state (single select): LMS code en / hi / mr
  const [language, setLanguage] = useState<CourseLanguageCode | ''>('');

  // Task 36: optional "version of" course. The new course joins that course's language versions.
  const [versionOf, setVersionOf] = useState<CourseItem | null>(null);
  const [versionCourses, setVersionCourses] = useState<CourseItem[]>([]);
  const [versionCoursesLoading, setVersionCoursesLoading] = useState<boolean>(false);
  useEffect(() => {
    let active = true;
    setVersionCoursesLoading(true);
    getCourseList({ limit: 100, offset: 0, sortBy: 'title', orderBy: 'ASC' })
      .then((res) => active && setVersionCourses(res.content || []))
      .finally(() => active && setVersionCoursesLoading(false));
    return () => {
      active = false;
    };
  }, []);
  // Languages the picked course already has a version in cannot be chosen again
  const takenLanguages = useMemo(
    () => new Set<string>(versionOf?.availableLanguages || (versionOf?.languageCode ? [versionOf.languageCode] : [])),
    [versionOf]
  );
  useEffect(() => {
    if (language && takenLanguages.has(language)) setLanguage('');
  }, [takenLanguages, language]);

  // Course Image & Cohort Association

  // The form is kept as a browser draft until the course is saved, so leaving the page does not lose it
  const draftValues = {
    courseName,
    shortDescription,
    targetAudience,
    learningDuration,
    assessmentDuration,
    deliveryMode,
    introduction,
    language,
    versionOf,
  };
  const applyDraft = (d: Partial<typeof draftValues>) => {
    setCourseName(d.courseName ?? COURSE_FORM_DEFAULTS.courseName);
    setShortDescription(d.shortDescription ?? COURSE_FORM_DEFAULTS.shortDescription);
    setTargetAudience(d.targetAudience ?? COURSE_FORM_DEFAULTS.targetAudience);
    setLearningDuration(d.learningDuration ?? COURSE_FORM_DEFAULTS.learningDuration);
    setAssessmentDuration(d.assessmentDuration ?? COURSE_FORM_DEFAULTS.assessmentDuration);
    setDeliveryMode(d.deliveryMode ?? COURSE_FORM_DEFAULTS.deliveryMode);
    setIntroduction(d.introduction ?? COURSE_FORM_DEFAULTS.introduction);
    setLanguage(d.language ?? COURSE_FORM_DEFAULTS.language);
    setVersionOf(d.versionOf ?? COURSE_FORM_DEFAULTS.versionOf);
  };
  const courseDraft = useFormDraft({
    key: 'course:new',
    values: draftValues,
    hasContent: JSON.stringify(draftValues) !== JSON.stringify(COURSE_FORM_DEFAULTS),
    apply: applyDraft,
  });
  const discardCourseDraft = () => {
    courseDraft.clear();
    applyDraft(COURSE_FORM_DEFAULTS);
  };

  // UI feedback states
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Save actions
  const validateForm = () => {
    if (!courseName.trim()) {
      setError(t('COURSES.CREATE.NAME_REQUIRED') || 'Course name is required');
      return false;
    }
    if (!language) {
      setError(t('COURSES.CREATE.LANGUAGE_REQUIRED') || 'Language is required');
      return false;
    }
    setError(null);
    return true;
  };

  // Course name and language are mandatory for both save buttons
  const canSave =
    Boolean(courseName.trim()) &&
    Boolean(language) &&
    isValidMinutes(learningDuration) &&
    isValidMinutes(assessmentDuration);

  const handleSaveCourse = async (statusToSave: 'published' | 'unpublished') => {
    if (!validateForm()) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const rawIntro = introduction.trim();
      const formattedDescription = rawIntro.startsWith('<') ? rawIntro : `<p>${rawIntro}</p>`;

      const payload: CreateCoursePayload = {
        title: courseName.trim(),
        shortDescription: shortDescription.trim() || targetAudience.trim() || 'Description',
        description: formattedDescription,
        status: statusToSave,
        prerequisites: [],
        params: {
          cohortId: DEFAULT_COHORT_ID,
          targetAudience: targetAudience.trim(),
          learningDuration: learningDuration.trim(),
          assessmentDuration: assessmentDuration.trim(),
          deliveryMode: deliveryMode.trim(),
          howItWorks: howItWorks.trim(),
        },
         // Content language (LMS courses.language); the LMS also keeps params.language in step
        language,
        featured: false,
      };

      const res = await createCourse(payload);
      const createdCourseId = res?.result?.courseId || (res?.result as any)?.id;
      courseDraft.clear();

      // Task 36: join the picked course's language versions. The course is saved either way;
      // a failed link can be redone from the Versions card on the course page.
      if (createdCourseId && versionOf?.courseId) {
        try {
          await linkCourseTranslation(createdCourseId, versionOf.courseId);
        } catch (linkErr: any) {
          console.error('Failed to link the course as a language version:', linkErr);
          setError(
            t('COURSES.CREATE.VERSION_LINK_FAILED', {
              reason: linkErr?.response?.data?.params?.errmsg || linkErr?.response?.data?.message || linkErr?.message || '',
            })
          );
        }
      }
      const successText =
        statusToSave === 'unpublished'
          ? (t('COURSES.CREATE.SAVED_AS_DRAFT', { name: courseName }) || `Course "${courseName}" saved as draft`)
          : (t('COURSES.CREATE.CREATED_OPENING_STRUCTURE') || `Course "${courseName}" created successfully`);

      setSuccessMsg(successText);

      setTimeout(() => {
        // Both saves open the saved course, where its modules and sections are added
        if (createdCourseId) {
          router.push(`/content/courses/${createdCourseId}`);
        } else {
          router.push(COURSES_LIST_PATH);
        }
      }, 1200);
    } catch (err: any) {
      console.error('Failed to create course:', err);
      const apiError =
        err?.response?.data?.params?.errmsg ||
        err?.response?.data?.message ||
        err?.message ||
        'Failed to create course. Please try again.';
      setError(apiError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box sx={{ py: 1, maxWidth: 1400, mx: 'auto' }}>
      {/* Breadcrumb Navigation */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, mb: 2, fontSize: '13px', color: NEUTRAL.muted }}>
        <span>{t('COURSES.BREADCRUMB_LEARNING') || 'Learning'}</span>
        <span>/</span>
        <Link
          href={COURSES_LIST_PATH}
          style={{ color: NEUTRAL.muted, textDecoration: 'none', transition: 'color 0.2s' }}
          onMouseEnter={(e) => (e.currentTarget.style.color = BRAND.primary)}
          onMouseLeave={(e) => (e.currentTarget.style.color = NEUTRAL.muted)}
        >
          {t('COURSES.BREADCRUMB_COURSES') || 'Courses'}
        </Link>
        <span>/</span>
        <Typography component="span" sx={{ color: NEUTRAL.ink, fontWeight: 600, fontSize: '13px' }}>
          {t('COURSES.CREATE.TITLE') || 'Create Course'}
        </Typography>
      </Box>

      {/* Header and Actions Bar */}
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
          <Typography variant="h4" sx={{ fontWeight: 700, color: 'text.primary', fontSize: '26px' }}>
            {t('COURSES.CREATE.TITLE') || 'Create Course'}
          </Typography>
          <Box
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              backgroundColor: '#EEF2FF',
              color: '#3730A3',
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 600,
              px: 1,
              py: 0.4,
              borderRadius: '4px',
            }}
          >
            {t('COURSES.CREATE.DOC_TAG') || 'Aspire LMS'}
          </Box>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <CommonButton
            variant="outlined"
            onClick={() => router.push(COURSES_LIST_PATH)}
            disabled={submitting}
          >
            {t('COMMON.CANCEL') || 'Cancel'}
          </CommonButton>

          <CommonButton
            variant="outlined"
            onClick={() => handleSaveCourse('unpublished')}
            disabled={submitting || !canSave}
          >
            {submitting ? <CircularProgress size={16} sx={{ mr: 1 }} /> : null}
            {t('COURSES.SAVE_AS_DRAFT') || 'Save as Draft'}
          </CommonButton>

          <CommonButton
            variant="primary"
            onClick={() => handleSaveCourse('published')}
            disabled={submitting || !canSave}
          >
            {submitting ? <CircularProgress size={16} color="inherit" sx={{ mr: 1 }} /> : null}
            {t('COURSES.CREATE.SAVE_AND_ADD_SECTIONS') || 'Save & Add Sections'}
          </CommonButton>
        </Box>
      </Box>

      {/* Notifications */}
      <DraftRestoredBanner restoredAt={courseDraft.restoredAt} onDiscard={discardCourseDraft} />

      {error && (
        <Alert severity="error" sx={{ mb: 2.5, borderRadius: '6px' }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {successMsg && (
        <Alert severity="success" sx={{ mb: 2.5, borderRadius: '6px' }} onClose={() => setSuccessMsg(null)}>
          {successMsg}
        </Alert>
      )}

      {/* 2-Column Layout */}
      <Grid container spacing={2.5}>
        {/* Left Column (8 cols): Course Overview (objectives are an Objectives block in a section) */}
        <Grid item xs={12} lg={8}>
          {/* Card 1: Course Overview */}
          <Paper elevation={0} sx={{ ...CARD_SX, mb: 2.5 }}>
            <Box sx={{ ...CARD_HEADER_SX, display: 'flex', alignItems: 'center' }}>
              <Typography sx={CARD_TITLE_SX}>{t('COURSES.CREATE.COURSE_OVERVIEW') || 'Course Overview'}</Typography>
            </Box>

            <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2.2 }}>
              {/* Course Name */}
              <CommonTextField
                id="course-name"
                label={t('COURSES.CREATE.COURSE_NAME') || 'Course Name'}
                required
                value={courseName}
                onChange={(e) => {
                  setCourseName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t('COURSES.CREATE.COURSE_NAME_PLACEHOLDER') || 'e.g. Introduction to Saving'}
              />

              {/* Short Description */}
              <CommonTextField
                id="course-short-description"
                label={t('COURSES.CREATE.SHORT_DESCRIPTION') || 'Short Description'}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                placeholder="Brief summary shown on course cards"
              />

              {/* Target Audience */}
              <CommonTextField
                id="course-target-audience"
                label={t('COURSES.CREATE.TARGET_AUDIENCE') || 'Target Audience'}
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder={t('COURSES.CREATE.TARGET_AUDIENCE_PLACEHOLDER') || 'e.g. Field trainers'}
              />

              {/* 3-column Durations & Mode */}
              <Grid container spacing={2}>
                <Grid item xs={12} sm={4}>
                  <CommonTextField
                    id="course-learning-duration"
                    label={t('COURSES.CREATE.LEARNING_CONTENT_MIN') || 'Learning Content (min)'}
                    value={learningDuration}
                    onChange={(e) => setLearningDuration(sanitizeMinutes(e.target.value))}
                    placeholder="45"
                    inputProps={{ inputMode: 'numeric', maxLength: MINUTES_MAX_DIGITS }}
                    error={!isValidMinutes(learningDuration)}
                    helperText={isValidMinutes(learningDuration) ? undefined : MINUTES_ERROR}
                  />
                </Grid>

                <Grid item xs={12} sm={4}>
                  <CommonTextField
                    id="course-assessment-duration"
                    label={t('COURSES.CREATE.ASSESSMENT_MIN') || 'Assessment (min)'}
                    value={assessmentDuration}
                    onChange={(e) => setAssessmentDuration(sanitizeMinutes(e.target.value))}
                    placeholder="15"
                    inputProps={{ inputMode: 'numeric', maxLength: MINUTES_MAX_DIGITS }}
                    error={!isValidMinutes(assessmentDuration)}
                    helperText={isValidMinutes(assessmentDuration) ? undefined : MINUTES_ERROR}
                  />
                </Grid>

                <Grid item xs={12} sm={4}>
                  <CommonTextField
                    id="course-delivery-mode"
                    label={t('COURSES.CREATE.DELIVERY_MODE') || 'Delivery Mode'}
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value)}
                    placeholder={t('COURSES.CREATE.DELIVERY_MODE_PLACEHOLDER') || 'Online learning via LMS'}
                  />
                </Grid>
              </Grid>

              {/* Introduction with Rich Text Toolbar */}
              <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                <FieldLabel label={t('COURSES.CREATE.INTRODUCTION') || 'Introduction'} htmlFor="course-introduction" />
                <RichTextField
                  id="course-introduction"
                  value={introduction}
                  onChange={setIntroduction}
                  placeholder={t('COURSES.CREATE.INTRODUCTION_PLACEHOLDER') || 'Enter course introduction...'}
                />
              </Box>

              {/* How it works */}
              <CommonTextField
                id="course-how-it-works"
                label={t('COURSES.CREATE.HOW_IT_WORKS') || 'How It Works'}
                multiline
                rows={2}
                value={howItWorks}
                InputProps={{ readOnly: true }}
                placeholder={t('COURSES.CREATE.HOW_IT_WORKS_PLACEHOLDER') || 'Explain progression and requirements...'}
              />
            </Box>
          </Paper>

        </Grid>

        {/* Right Column (4 cols): Cohort Settings + Image + Language + Added after saving */}
        <Grid item xs={12} lg={4}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            {/* Card 5: Language */}
            <Paper elevation={0} sx={CARD_SX}>
              <Box
                sx={{
                  ...CARD_HEADER_SX,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography sx={CARD_TITLE_SX}>{t('COMMON.LANGUAGE') || 'Language'}<span style={{ color: '#D92D20' }}> *</span></Typography>
              </Box>

              <Box sx={{ p: 2.5 }}>
                <CommonRadioGroup
                  name="course-language"
                  row={false}
                  value={language}
                  onChange={(value) => setLanguage(value as CourseLanguageCode)}
                  options={LANGUAGE_OPTIONS.map((option) => ({
                    value: option.value,
                     label: takenLanguages.has(option.value)
                      ? t('COURSES.CREATE.LANGUAGE_TAKEN', { language: t(option.labelKey) })
                      : t(option.labelKey),
                    disabled: takenLanguages.has(option.value),
                  }))}
                />

                <Typography variant="caption" sx={{ color: NEUTRAL.muted, fontSize: '12px', display: 'block', mt: 1.5 }}>
                  {t('COURSES.CREATE.ONE_LANGUAGE_HINT') || 'Choose the primary language for this course content.'}
                </Typography>
                   {/* Task 36: this course is a language version of an existing course (optional) */}
                <Box sx={{ mt: 2.5 }}>
                  <FieldLabel label={t('COURSES.CREATE.VERSION_OF')} />
                  <Autocomplete
                    size="small"
                    options={versionCourses}
                    loading={versionCoursesLoading}
                    value={versionOf}
                    onChange={(_, value) => setVersionOf(value)}
                    getOptionLabel={(option) => option.title || ''}
                    isOptionEqualToValue={(option, value) => option.courseId === value.courseId}
                    renderOption={(props, option) => (
                      <li {...props} key={option.courseId}>
                        <Box>
                          <Typography sx={{ fontSize: '14px' }}>{option.title}</Typography>
                          <Typography sx={{ fontSize: '12px', color: NEUTRAL.muted }}>
                            {(option.availableLanguages || [option.languageCode])
                              .map((code) => t(courseLanguageLabelKey(code)))
                              .join(', ')}
                          </Typography>
                        </Box>
                      </li>
                    )}
                    renderInput={(params) => (
                      <TextField {...params} placeholder={t('COURSES.CREATE.VERSION_OF_PLACEHOLDER')} />
                    )}
                  />
                  <Typography variant="caption" sx={{ color: NEUTRAL.muted, fontSize: '12px', display: 'block', mt: 1 }}>
                    {t('COURSES.CREATE.VERSION_OF_HINT')}
                  </Typography>
                </Box>
              </Box>
            </Paper>

            {/* Card 6: Added after saving */}
            <Paper elevation={0} sx={CARD_SX}>
              <Box sx={CARD_HEADER_SX}>
                <Typography sx={CARD_TITLE_SX}>{t('COURSES.CREATE.ADDED_AFTER_SAVING') || 'Added after saving'}</Typography>
              </Box>

              <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.2 }}>
                <Typography sx={{ fontSize: '14px', color: NEUTRAL.ink }}>
                  {t('COURSES.CREATE.SECTIONS_WITH_CONTENT') || 'Sections with interactive modules and video watch'}
                </Typography>
                <Typography sx={{ fontSize: '14px', color: NEUTRAL.ink }}>
                  {t('COURSES.CREATE.FAQS_SUMMARY_TRANSITION') || 'Summary notes and transition material'}
                </Typography>
                <Box>
                  <Box
                    component="span"
                    sx={{
                      backgroundColor: '#E0E7FF',
                      color: '#1E3A8A',
                      fontSize: '13px',
                      fontWeight: 600,
                      px: 0.9,
                      py: 0.3,
                      borderRadius: '4px',
                      display: 'inline-block',
                    }}
                  >
                    {t('COURSES.CREATE.LINKED_COURSE_ASSESSMENT') || 'Linked Course Assessment'}
                  </Box>
                </Box>
                <Typography variant="caption" sx={{ color: NEUTRAL.muted, fontSize: '12px', display: 'block', mt: 1 }}>
                  {t('COURSES.CREATE.ALL_APPEAR_IN_EVERY_COURSE') || 'All components will be configurable once saved.'}
                </Typography>
              </Box>
            </Paper>
          </Box>
        </Grid>
      </Grid>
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
