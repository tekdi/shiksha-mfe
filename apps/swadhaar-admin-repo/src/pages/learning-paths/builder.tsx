import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/router';
import { Box, Typography, Button, Paper, Grid, TextField, FormControl, MenuItem, Tabs, Tab, FormControlLabel, Checkbox, IconButton, Tooltip, Alert, CircularProgress, Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import SearchSelect from '@/components/common/SearchSelect';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import Link from 'next/link';
import {
  getCertificateTemplates,
  attachCourseTemplate,
  CertificateTemplate,
  DEFAULT_CERTIFICATE_TEMPLATE_ID,
} from '@/services/CertificateService';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../next-i18next.config.js';
import { getCourseList, CourseItem } from '@/services/CourseService';
import { searchContentLibrary } from '@/services/ContentLibraryService';
import {
  createPathway,
  getPathwayById,
  updatePathway,
  setCoursePathway,
  pathwayIdFromResponse,
  getPathwayEnrolled,
  getEnrolleesOfCourses,
  enrolLearnerInCourses,
    withLanguageVersions,
  syncLanguageVersions,
  pathStepCourses,
  addPathwayCohorts,
  addPathwayUsers,
} from '@/services/PathwayService';
import { getCohortLearnerIds } from '@/services/CohortService';
import { runWithConcurrency } from '@/utils/concurrency';
import EnrolLearningPathModal from '@/components/common/EnrolLearningPathModal';
import CourseLanguageTags from '@/components/content/CourseLanguageTags';
import useUnsavedChangesGuard from '@/hooks/useUnsavedChangesGuard';

interface SequenceItem {
  id: string;
  stepNumber: number;
  label: string;
  title: string;
  unlockCondition: string;
  courseId?: string;
  /** Set when the step is an assessment (a test), not a course */
  testId?: string;
}

const ASSESSMENT_PREFIX = 'assessment:';
/** Language chip under a course step, with "Also in …" when the course has other language versions */
const StepLanguageTags: React.FC<{ course?: CourseItem }> = ({ course }) =>
  course ? (
    <Box sx={{ mt: 0.5 }}>
      <CourseLanguageTags
        languageCode={course.languageCode}
        availableLanguages={course.availableLanguages}
        direction="row"
      />
    </Box>
  ) : null;

const BUILDER_CARD_SX = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #D6D3CC',
  borderRadius: '10px',
  overflow: 'hidden',
};

const BUILDER_CARD_HEADER_SX = {
  px: 2.5,
  py: 1.8,
  borderBottom: '1px solid #ECEAE5',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  backgroundColor: '#FAF9F6',
};

const DateField: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({
  label,
  value,
  onChange,
}) => (
  <Box>
    <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C', mb: 0.6 }}>{label}</Typography>
    <TextField
      fullWidth
      size="small"
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      sx={{
        '& .MuiOutlinedInput-root': {
          borderRadius: '6px',
          '&:hover fieldset': { borderColor: '#E6873C' },
          '&.Mui-focused fieldset': { borderColor: '#E6873C' },
        },
      }}
    />
  </Box>
);

const NEW_PATH_TITLE = 'New learning path';

const toPathKey = (name: string): string => {
  // Runs of other characters collapse to one `_`; splitting on `_` then drops the leading and trailing ones
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').split('_').filter(Boolean).join('_');
  return `${slug || 'learning_path'}_${Date.now()}`;
};

const renumber = (items: SequenceItem[]): SequenceItem[] =>
  items.map((item, idx) => ({
    ...item,
    stepNumber: idx + 1,
    unlockCondition: idx === 0 ? 'Open from start' : 'Unlocks after previous',
  }));

export default function LearningPathBuilderPage() {
  const router = useRouter();

  // The route id is a pathway id when editing; the create page has none
  const queryId = typeof router.query.id === 'string' ? router.query.id : '';
  const pathwayId = queryId && queryId !== 'new' ? queryId : '';
  const [pathName, setPathName] = useState('');
  const [pathDescription, setPathDescription] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pathTitle = pathName.trim() || NEW_PATH_TITLE;
  const [coursesList, setCoursesList] = useState<CourseItem[]>([]);
  const [sequence, setSequence] = useState<SequenceItem[]>([]);
  // Courses linked to this path when it was loaded; the ones removed in the builder are unlinked on save
  const linkedCourseIds = useRef<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Form states
  const [startDate, setStartDate] = useState('2026-11-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [deadline, setDeadline] = useState('2026-12-31');
  const [generateCertificate, setGenerateCertificate] = useState(true);
  const [certificateTemplate, setCertificateTemplate] = useState('');
  const [certificateTemplates, setCertificateTemplates] = useState<CertificateTemplate[]>([]);

  // Enrolled status state
  const [enrolledSummary, setEnrolledSummary] = useState({
    groups: 'No groups enrolled yet',
    users: 'No individual users enrolled yet',
  });
  // After an enrol or a removal: shows the total enrolled now, not only the latest change
  const refreshEnrolledSummary = () => {
    if (!pathwayId) return;
    getPathwayEnrolled(pathwayId)
      .then(({ groupIds, userIds }) =>
        setEnrolledSummary({
          groups: groupIds.length ? `${groupIds.length} groups enrolled` : 'No groups enrolled yet',
          users: userIds.length ? `${userIds.length} individual users enrolled` : 'No individual users enrolled yet',
        })
      )
      .catch((err) => console.error('Could not refresh enrolled summary:', err));
  };

  // Modals
  const [isEnrolModalOpen, setIsEnrolModalOpen] = useState(false);
  const [isAddCourseModalOpen, setIsAddCourseModalOpen] = useState(false);
  const [selectedCourseToAdd, setSelectedCourseToAdd] = useState<string>('');
  const [addTab, setAddTab] = useState<'course' | 'assessment'>('course');
  const [assessmentsList, setAssessmentsList] = useState<Array<{ identifier: string; name: string }>>([]);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Navigation guard against unsaved changes
  useUnsavedChangesGuard(
    isDirty && !saveSuccess,
    'You have unsaved changes in the Learning Path Builder. Are you sure you want to leave this page?'
  );

  /** The course behind a path step, for its language chips */
  const stepCourse = (courseId: string) => coursesList.find((c) => c.identifier === courseId);

  // Courses that can be added to the path, then (when editing) the pathway and its steps
  const fetchCourses = useCallback(async () => {
    setLoading(true);
    try {
      const response = await getCourseList({
        limit: 100,
        filters: {
          primaryCategory: ['Course'],
        },
      });
      const courses = response.content || [];
      setCoursesList(courses);

      if (pathwayId) {
        const pathway = await getPathwayById(pathwayId);
        setPathName(pathway?.name || '');
        setPathDescription(pathway?.description || '');
        // A course belongs to a path through its params.pathwayId
               // ...and its saved position is params.pathwayStep: show the courses in that order (those without one last)
        const stepOf = (c: any) => Number(c.params?.pathwayStep) || Number.MAX_SAFE_INTEGER;
        // (a course's Hindi and Marathi versions carry the path's params too but are not extra steps)
        const linked = pathStepCourses(courses.filter((c) => c.params?.pathwayId === pathwayId)).sort((a, b) => stepOf(a) - stepOf(b));
        linkedCourseIds.current = linked.map((c) => c.identifier);
        const savedTemplateId = linked.find((c) => c.params?.certificateTemplateId)?.params?.certificateTemplateId;
        if (savedTemplateId) setCertificateTemplate(savedTemplateId);
        // The groups and users enrolled earlier are recorded on the path's courses
        const groupIds = new Set<string>();
        const userIds = new Set<string>();
        linked.forEach((c) => {
          (c.params?.enrolledCohortIds || []).forEach((id: string) => groupIds.add(id));
          (c.params?.enrolledUserIds || []).forEach((id: string) => userIds.add(id));
        });
        setEnrolledSummary({
          groups: groupIds.size ? `${groupIds.size} groups enrolled` : 'No groups enrolled yet',
          users: userIds.size ? `${userIds.size} individual users enrolled` : 'No individual users enrolled yet',
        });
        setSequence(
          renumber(
            linked.map((course, idx) => ({
              id: course.identifier,
              stepNumber: idx + 1,
              label: `Course ${idx} + assessment`,
              title: course.cleanTitle || course.name || 'Untitled course',
              unlockCondition: '',
              courseId: course.identifier,
            }))
          )
        );
      } else {
        setSequence([]);
      }
    } catch (err) {
      console.error('Could not load learning path data:', err);
      setSaveError('Failed to load the learning path.');
    } finally {
      setLoading(false);
    }
  }, [pathwayId]);

  useEffect(() => {
    if (!router.isReady) return;
    fetchCourses();
  }, [fetchCourses, router.isReady]);

  useEffect(() => {
    getCertificateTemplates()
      .then((templates) => {
        setCertificateTemplates(templates);
        setCertificateTemplate(
          (current) =>
            current ||
            (templates.some((t) => t.templateId === DEFAULT_CERTIFICATE_TEMPLATE_ID)
              ? DEFAULT_CERTIFICATE_TEMPLATE_ID
              : templates[0]?.templateId) ||
            DEFAULT_CERTIFICATE_TEMPLATE_ID
        );
      })
      .catch((err) => console.error('Failed to load certificate templates:', err));
  }, []);

  // Sequence Reordering Functions (Up / Down)
  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const newSeq = [...sequence];
    const temp = newSeq[index];
    newSeq[index] = newSeq[index - 1];
    newSeq[index - 1] = temp;

    // Recalculate step numbers and unlock rules
    const updated = newSeq.map((item, idx) => ({
      ...item,
      stepNumber: idx + 1,
      unlockCondition: idx === 0 ? 'Open from start' : 'Unlocks after previous',
    }));
    setSequence(updated);
    setIsDirty(true);
  };

  const handleMoveDown = (index: number) => {
    if (index === sequence.length - 1) return;
    const newSeq = [...sequence];
    const temp = newSeq[index];
    newSeq[index] = newSeq[index + 1];
    newSeq[index + 1] = temp;

    const updated = newSeq.map((item, idx) => ({
      ...item,
      stepNumber: idx + 1,
      unlockCondition: idx === 0 ? 'Open from start' : 'Unlocks after previous',
    }));
    setSequence(updated);
    setIsDirty(true);
  };

  const handleRemoveItem = (id: string) => {
    const newSeq = sequence.filter((item) => item.id !== id);
    const updated = newSeq.map((item, idx) => ({
      ...item,
      stepNumber: idx + 1,
      unlockCondition: idx === 0 ? 'Open from start' : 'Unlocks after previous',
    }));
    setSequence(updated);
    setIsDirty(true);
  };

  // Assessments the admin can add as a step, next to the courses
  useEffect(() => {
    searchContentLibrary({ tab: 'assessments', query: '', limit: 100, offset: 0 })
      .then((res) => setAssessmentsList(res.content.map((c) => ({ identifier: c.identifier, name: c.name }))))
      .catch(() => setAssessmentsList([]));
  }, []);

  const handleAddCourseToSequence = () => {
    if (!selectedCourseToAdd) return;
    if (selectedCourseToAdd.startsWith(ASSESSMENT_PREFIX)) {
      const testId = selectedCourseToAdd.slice(ASSESSMENT_PREFIX.length);
      const test = assessmentsList.find((a) => a.identifier === testId);
      if (!test) return;
      setSequence([
        ...sequence,
        {
          id: `seq-${Date.now()}`,
          stepNumber: sequence.length + 1,
          label: 'Assessment',
          title: test.name,
          unlockCondition: sequence.length === 0 ? 'Open from start' : 'Unlocks after previous',
          testId,
        },
      ]);
      setIsAddCourseModalOpen(false);
      setSelectedCourseToAdd('');
      setIsDirty(true);
      return;
    }
    const course = coursesList.find((c) => c.identifier === selectedCourseToAdd);
    if (!course) return;

    const newItem: SequenceItem = {
      id: `seq-${Date.now()}`,
      stepNumber: sequence.length + 1,
      label: `Course ${sequence.length} + assessment`,
      title: course.cleanTitle || course.name,
      unlockCondition: sequence.length === 0 ? 'Open from start' : 'Unlocks after previous',
      courseId: course.identifier,
    };

    setSequence([...sequence, newItem]);
    setIsAddCourseModalOpen(false);
    setSelectedCourseToAdd('');
    setIsDirty(true);
  };

  // A name and at least one course or assessment are mandatory
  const canSave = Boolean(pathName.trim()) && sequence.length > 0;

  const handleSave = async () => {
    if (!pathName.trim()) {
      setSaveError('Learning path name is required.');
      return;
    }
    setSaveError(null);
    setSaving(true);
    try {
      let savedPathwayId = pathwayId;
      if (pathwayId) {
        await updatePathway(pathwayId, {
          name: pathName.trim(),
          description: pathDescription.trim(),
          is_active: true,
        });
      } else {
        const created = await createPathway({
          key: toPathKey(pathName),
          name: pathName.trim(),
          description: pathDescription.trim(),
          // display_order is left out: a taken order is ignored and the service appends (max + 1) anyway
          is_active: true,
        });
        savedPathwayId = pathwayIdFromResponse(created);
      }

      // Link the courses to the path: PATCH /lms-service/v1/courses/:courseId with params.pathwayId
      // (/user/v1/pathway/order/structure orders pathways, not the courses inside one)
      const courseIds = sequence.map((item) => item.courseId).filter(Boolean) as string[];
      if (courseIds.length > 0 && !savedPathwayId) {
        throw new Error('The learning path was created but its id was not returned, so the courses were not linked.');
      }
      const removed = linkedCourseIds.current.filter((id) => !courseIds.includes(id));
       // Courses added to a path that already has groups or users: they are enrolled in the new courses too
      // (the learner app lists only the courses a learner is enrolled in)
      const addedCourseIds = courseIds.filter((id) => !linkedCourseIds.current.includes(id));
      const keptCourseIds = linkedCourseIds.current.filter((id) => courseIds.includes(id));
      const enrollees =
        addedCourseIds.length > 0 && keptCourseIds.length > 0
          ? await getEnrolleesOfCourses(keptCourseIds)
          : { groupIds: [] as string[], userIds: [] as string[] };
         // Never save a course without a template: fall back to the shared default
      const templateToAttach = certificateTemplate || DEFAULT_CERTIFICATE_TEMPLATE_ID;
      await Promise.all([
        // The step is the course's position in the sequence, saved as params.pathwayStep
        ...courseIds.map((id, index) =>
         setCoursePathway(id, savedPathwayId, generateCertificate ? templateToAttach : '', index + 1, pathName.trim())
        ),
        ...removed.map((id) => setCoursePathway(id, null)),
      ]);
        // The language versions of every course follow it: into the path with the same step, or out of it
      const removedVersions = (await withLanguageVersions(removed, false)).filter((id) => !removed.includes(id));
      await Promise.all(removedVersions.map((id) => setCoursePathway(id, null)));
        if (addedCourseIds.length > 0 && (enrollees.groupIds.length > 0 || enrollees.userIds.length > 0)) {
       // The new courses' language versions are enrolled too
        const addedWithVersions = await withLanguageVersions(addedCourseIds);
          const groupLearners = await Promise.all(enrollees.groupIds.map((id) => getCohortLearnerIds(id)));
        const learnerIds = Array.from(new Set([...groupLearners.flat(), ...enrollees.userIds]));
        let failed = 0;
        await runWithConcurrency(learnerIds, 5, (learnerId) =>
           enrolLearnerInCourses(learnerId, addedWithVersions).then(
            () => undefined,
            () => {
              failed += 1;
            }
          )
        );
       if (enrollees.groupIds.length > 0) await addPathwayCohorts(addedWithVersions, enrollees.groupIds);
        if (enrollees.userIds.length > 0) await addPathwayUsers(addedWithVersions, enrollees.userIds);
        if (failed > 0) {
          throw new Error(`The path was saved, but ${failed} of ${learnerIds.length} learner(s) could not be enrolled in the new courses. Use Enrol to retry.`);
        }
      }
      linkedCourseIds.current = courseIds;

      // Attach the selected certificate template to the path's courses
       // Attach the certificate template to the path's courses
      if (generateCertificate && templateToAttach) {
        await attachCourseTemplate(templateToAttach, courseIds);
      }

      setIsDirty(false);
      setSaveSuccess(true);
      setTimeout(() => {
        router.push('/learning-paths');
      }, 1000);
    } catch (err: any) {
      setSaveError(
        err?.response?.data?.params?.errmsg || err?.response?.data?.message || err?.message || 'Failed to save the learning path.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ py: 1, backgroundColor: '#F4F3EF', minHeight: 'calc(100vh - 120px)', m: -2, p: 3 }}>
      {/* Breadcrumb Navigation matching Image 2 */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2.5 }}>
        <Link href="/learning-paths" style={{ textDecoration: 'none' }}>
          <Typography
            variant="body2"
            sx={{ color: '#6B6862', fontSize: '13px', '&:hover': { color: '#E6873C' } }}
          >
            Learning
          </Typography>
        </Link>
        <Typography variant="body2" sx={{ color: '#8A867F', fontSize: '13px' }}>
          /
        </Typography>
        <Link href="/learning-paths" style={{ textDecoration: 'none' }}>
          <Typography
            variant="body2"
            sx={{ color: '#6B6862', fontSize: '13px', '&:hover': { color: '#E6873C' } }}
          >
            Learning paths
          </Typography>
        </Link>
        <Typography variant="body2" sx={{ color: '#8A867F', fontSize: '13px' }}>
          /
        </Typography>
        <Typography variant="body2" sx={{ color: '#1F1E1C', fontSize: '13px', fontWeight: 600 }}>
          {pathTitle}
        </Typography>
      </Box>

      {/* Header & Actions */}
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
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, mb: 0.5, flexWrap: 'wrap' }}>
            <Typography variant="h4" sx={{ fontWeight: 700, color: '#1F1E1C', fontSize: '26px' }}>
              {pathTitle}
            </Typography>
          </Box>
        </Box>

        {/* Top Right Action Buttons matching Image 2 */}
        <Box sx={{ display: 'flex', gap: 1.2, alignItems: 'center' }}>
          <Button
            variant="outlined"
            onClick={() => router.push('/learning-paths')}
            sx={{
              borderColor: '#D6D3CC',
              color: '#1F1E1C',
              backgroundColor: '#FFFFFF',
              fontWeight: 600,
              fontSize: '13px',
              textTransform: 'none',
              borderRadius: '6px',
              height: 38,
              '&:hover': { borderColor: '#E6873C', backgroundColor: '#FDF3E9' },
            }}
          >
            Cancel
          </Button>

          <Button
            variant="outlined"
            onClick={() => setIsEnrolModalOpen(true)}
            disabled={!canSave}
            sx={{
              borderColor: '#E6873C',
              color: '#E6873C',
              backgroundColor: '#FFFFFF',
              fontWeight: 600,
              fontSize: '13px',
              textTransform: 'none',
              borderRadius: '6px',
              height: 38,
              '&:hover': {
                borderColor: '#C66C23',
                backgroundColor: '#FDF3E9',
              },
            }}
          >
            Enroll users or groups
          </Button>

          <Button
            variant="contained"
            onClick={handleSave}
            disabled={saving || !canSave}
            sx={{
              backgroundColor: '#E6873C',
              color: '#FFFFFF',
              fontWeight: 600,
              fontSize: '13px',
              textTransform: 'none',
              borderRadius: '6px',
              height: 38,
              boxShadow: 'none',
              '&:hover': { backgroundColor: '#C66C23', boxShadow: 'none' },
            }}
          >
            Save
          </Button>
        </Box>
      </Box>

      {saveError && (
        <Alert severity="error" sx={{ mb: 3 }} onClose={() => setSaveError(null)}>
          {saveError}
        </Alert>
      )}

      {saveSuccess && (
        <Alert severity="success" sx={{ mb: 3 }}>
          Learning path sequence and settings saved successfully! Redirecting...
        </Alert>
      )}

      {/* Main Grid: Left Column 2/3 (Sequence & prerequisites), Right Column 1/3 (Settings) */}
      <Grid container spacing={3}>
        {/* Left Column (Sequence and prerequisites) */}
        <Grid item xs={12} md={8}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Paper elevation={0} sx={{ ...BUILDER_CARD_SX, p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <Box>
                <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C', mb: 0.6 }}>
                  Learning path name<span style={{ color: "#D92D20" }}> *</span>
                </Typography>
                <TextField
                  fullWidth
                  size="small"
                  value={pathName}
                  onChange={(e) => {
                    setPathName(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="e.g. Financial Inclusion Training Programme"
                />
              </Box>
              <Box>
                <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C', mb: 0.6 }}>
                  Description (optional)
                </Typography>
                <TextField
                  fullWidth
                  size="small"
                  multiline
                  minRows={2}
                  value={pathDescription}
                  onChange={(e) => {
                    setPathDescription(e.target.value);
                    setIsDirty(true);
                  }}
                />
              </Box>
            </Paper>

            {/* Header row for Sequence */}
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
              <Typography sx={{ fontSize: '17px', fontWeight: 600, color: '#1F1E1C' }}>
                Sequence and prerequisites
              </Typography>
              <Button
                size="small"
                variant="outlined"
                // startIcon={<AddCircleOutlineIcon />}
                onClick={() => setIsAddCourseModalOpen(true)}
                sx={{
                  borderColor: '#D6D3CC',
                  color: '#1F1E1C',
                  backgroundColor: '#FFFFFF',
                  fontWeight: 600,
                  fontSize: '12px',
                  textTransform: 'none',
                  borderRadius: '6px',
                  height: 32,
                  '&:hover': { borderColor: '#E6873C', backgroundColor: '#FDF3E9' },
                }}
              >
                + Add course or assessment
              </Button>
            </Box>

            {/* Sequence Item Cards with Up / Down reordering */}
            {loading ? (
              <Box sx={{ p: 4, display: 'flex', justifyContent: 'center' }}>
                <CircularProgress size={32} sx={{ color: '#E6873C' }} />
              </Box>
            ) : (
              sequence.map((item, index) => (
                <Box key={item.id} sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
                  {/* Up / Down Arrow buttons matching Image 2 */}
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <IconButton
                      size="small"
                      disabled={index === 0}
                      onClick={() => handleMoveUp(index)}
                      sx={{
                        width: 28,
                        height: 28,
                        border: '1px solid #D6D3CC',
                        borderRadius: '6px',
                        backgroundColor: '#FFFFFF',
                        color: index === 0 ? '#BDB9B1' : '#1F1E1C',
                        '&:hover': {
                          backgroundColor: '#FDF3E9',
                          borderColor: '#E6873C',
                          color: '#E6873C',
                        },
                      }}
                    >
                      <KeyboardArrowUpIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                    <IconButton
                      size="small"
                      disabled={index === sequence.length - 1}
                      onClick={() => handleMoveDown(index)}
                      sx={{
                        width: 28,
                        height: 28,
                        border: '1px solid #D6D3CC',
                        borderRadius: '6px',
                        backgroundColor: '#FFFFFF',
                        color: index === sequence.length - 1 ? '#BDB9B1' : '#1F1E1C',
                        '&:hover': {
                          backgroundColor: '#FDF3E9',
                          borderColor: '#E6873C',
                          color: '#E6873C',
                        },
                      }}
                    >
                      <KeyboardArrowDownIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                  </Box>

                  {/* Course Sequence Card */}
                  <Paper
                    elevation={0}
                    sx={{
                      flexGrow: 1,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      p: 1.8,
                      px: 2,
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #D6D3CC',
                      borderRadius: '10px',
                      transition: 'border-color 0.2s',
                      '&:hover': { borderColor: '#E6873C' },
                    }}
                  >
                    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
                      {/* Step Number Circle */}
                      <Box
                        sx={{
                          width: 28,
                          height: 28,
                          borderRadius: '14px',
                          backgroundColor: '#EEEDE9',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#1F1E1C',
                        }}
                      >
                        {item.stepNumber}
                      </Box>

                      {/* Course Title & Label */}
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.2 }}>
                        <Typography variant="caption" sx={{ color: '#6B6862', fontSize: '12px' }}>
                          {item.label}
                        </Typography>
                        <Typography sx={{ fontSize: '14px', fontWeight: 600, color: '#1F1E1C' }}>
                          {item.title}
                        </Typography>
                        {item.courseId && <StepLanguageTags course={stepCourse(item.courseId)} />}
                      </Box>
                    </Box>

                    {/* Unlock Status Pill & Remove Action */}
                    <Box sx={{ display: 'flex', gap: 1.2, alignItems: 'center' }}>
                      <Box
                        sx={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          px: 1.2,
                          py: 0.3,
                          borderRadius: '11px',
                          fontSize: '12px',
                          fontWeight: 500,
                          backgroundColor: '#EEEDE9',
                          color: '#3D3B37',
                        }}
                      >
                        {item.unlockCondition}
                      </Box>

                      <Tooltip title="Remove from sequence">
                        <IconButton
                          size="small"
                          onClick={() => handleRemoveItem(item.id)}
                          sx={{
                            color: '#BA1A1A',
                            '&:hover': { backgroundColor: '#FEE2E2' },
                          }}
                        >
                          <RemoveCircleOutlineIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  </Paper>
                </Box>
              ))
            )}

            {/* Hint & Unlock Rule Banner matching Image 2 */}
            <Typography variant="caption" sx={{ color: '#6B6862', pl: 5, fontSize: '12px' }}>
              + Courses 4, 5, 6
            </Typography>

            <Paper
              elevation={0}
              sx={{
                display: 'flex',
                gap: 1.2,
                alignItems: 'center',
                p: 1.8,
                px: 2,
                backgroundColor: '#FFFFFF',
                border: '1px solid #D6D3CC',
                borderRadius: '10px',
                mt: 0.5,
              }}
            >
              <Typography sx={{ fontSize: '14px', color: '#1F1E1C' }}>
                Unlock rule: previous course completed{' '}
                <strong style={{ fontWeight: 600 }}>and</strong> its assessment passed
              </Typography>
            </Paper>
          </Box>
        </Grid>

        {/* Right Column (Dates, Certificate, Enrolled) */}
        <Grid item xs={12} md={4}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            {/* Card 1: Dates */}
            <Paper elevation={0} sx={BUILDER_CARD_SX}>
              <Box sx={BUILDER_CARD_HEADER_SX}>
                <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
                  Dates
                </Typography>
              </Box>

              <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <DateField label="Start date" value={startDate} onChange={setStartDate} />

                <DateField label="End date" value={endDate} onChange={setEndDate} />

                <DateField label="Completion deadline" value={deadline} onChange={setDeadline} />
              </Box>
            </Paper>

            {/* Card 2: Certificate */}
            <Paper elevation={0} sx={BUILDER_CARD_SX}>
              <Box
                sx={{
                  px: 2.5,
                  py: 1.8,
                  borderBottom: '1px solid #ECEAE5',
                  backgroundColor: '#FAF9F6',
                }}
              >
                <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
                  Certificate
                </Typography>
              </Box>

              <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={generateCertificate}
                      onChange={(e) => setGenerateCertificate(e.target.checked)}
                      sx={{ color: '#E6873C', '&.Mui-checked': { color: '#E6873C' } }}
                    />
                  }
                  label={
                    <Typography sx={{ fontSize: '13px', fontWeight: 500, color: '#1F1E1C' }}>
                      Generate automatically on completion
                    </Typography>
                  }
                />

                <Box>
                  <Typography sx={{ fontSize: '13px', fontWeight: 600, color: '#1F1E1C', mb: 0.6 }}>
                    Certificate template
                  </Typography>
                  <FormControl fullWidth size="small">
                    <SearchSelect
                      value={certificateTemplate}
                      onChange={(e) => {
                        setCertificateTemplate(e.target.value);
                        setIsDirty(true);
                      }}
                      sx={{
                        borderRadius: '6px',
                        '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#E6873C' },
                        '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#E6873C' },
                      }}
                    >
                      {certificateTemplates.map((t) => (
                        <MenuItem key={t.templateId} value={t.templateId}>
                          {t.title}
                        </MenuItem>
                      ))}
                    </SearchSelect>
                  </FormControl>
                </Box>
              </Box>
            </Paper>

            {/* Card 3: Enrolled */}
            <Paper elevation={0} sx={BUILDER_CARD_SX}>
              <Box sx={BUILDER_CARD_HEADER_SX}>
                <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
                  Enrolled
                </Typography>
                <Tooltip title="Enroll users or groups">
                  <IconButton
                    size="small"
                    onClick={() => setIsEnrolModalOpen(true)}
                    sx={{
                      color: '#1F1E1C',
                      border: '1px solid #D6D3CC',
                      borderRadius: '6px',
                      width: 28,
                      height: 28,
                      '&:hover': {
                        backgroundColor: '#FDF3E9',
                        borderColor: '#E6873C',
                        color: '#E6873C',
                      },
                    }}
                  >
                    <PersonAddAlt1OutlinedIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              </Box>

              <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography sx={{ fontSize: '14px', color: '#1F1E1C' }}>
                  {enrolledSummary.groups}
                </Typography>
                <Typography sx={{ fontSize: '14px', color: '#1F1E1C' }}>
                  {enrolledSummary.users}
                </Typography>
              </Box>
            </Paper>
          </Box>
        </Grid>
      </Grid>

      {/* Enrol Dialog */}
      <EnrolLearningPathModal
        open={isEnrolModalOpen}
        onClose={() => setIsEnrolModalOpen(false)}
        learningPathTitle={pathTitle}
        pathwayId={pathwayId}
        courseIds={sequence.map((item) => item.courseId).filter(Boolean) as string[]}
        onEnrolSuccess={refreshEnrolledSummary}
        onRemoved={refreshEnrolledSummary}
      />

      {/* Add Course to Sequence Dialog */}
      <Dialog
        open={isAddCourseModalOpen}
        onClose={() => setIsAddCourseModalOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 600, fontSize: '18px' }}>
          Add Course or Assessment to Sequence
        </DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <Tabs
            value={addTab}
            onChange={(_, value) => {
              setAddTab(value);
              setSelectedCourseToAdd('');
            }}
            sx={{
              mb: 2,
              minHeight: 40,
              borderBottom: '1px solid #D6D3CC',
              '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, minHeight: 40 },
              '& .Mui-selected': { color: '#E6873C' },
              '& .MuiTabs-indicator': { backgroundColor: '#E6873C' },
            }}
          >
            <Tab value="course" label="Course" />
            <Tab value="assessment" label="Assessment" />
          </Tabs>
          <FormControl fullWidth size="small">
            <SearchSelect
              value={selectedCourseToAdd}
              onChange={(e) => setSelectedCourseToAdd(e.target.value)}
              displayEmpty
              sx={{
                borderRadius: '6px',
                '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#E6873C' },
                '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#E6873C' },
              }}
            >
              <MenuItem value="" disabled>
                {addTab === 'course' ? 'Select course' : 'Select assessment'}
              </MenuItem>
              {addTab === 'course'
                ? coursesList.map((c) => {
                  const added = sequence.some((item) => item.courseId === c.identifier);
                  return (
                   <MenuItem key={c.identifier} value={c.identifier} disabled={added} sx={{ gap: 1 }}>
                      <Checkbox size="small" checked={added} disabled sx={{ p: 0 }} />
                      <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {c.cleanTitle || c.name}
                      </Box>
                      {/* Language versions (Task 36): an English course shows "Also in Hindi, Marathi" */}
                      <CourseLanguageTags
                        languageCode={c.languageCode}
                        availableLanguages={c.availableLanguages}
                        direction="row"
                      />
                    </MenuItem>
                  );
                })
                : assessmentsList.map((a) => {
                  const added = sequence.some((item) => item.testId === a.identifier);
                  return (
                    <MenuItem key={a.identifier} value={`${ASSESSMENT_PREFIX}${a.identifier}`} disabled={added}>
                      <Checkbox size="small" checked={added} disabled sx={{ p: 0, mr: 1 }} />
                      {a.name}
                    </MenuItem>
                  );
                })}
            </SearchSelect>
          </FormControl>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0 }}>
          <Button
            onClick={() => setIsAddCourseModalOpen(false)}
            sx={{ textTransform: 'none', color: '#6B6862' }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            disabled={!selectedCourseToAdd}
            onClick={handleAddCourseToSequence}
            sx={{
              backgroundColor: '#E6873C',
              color: '#FFFFFF',
              textTransform: 'none',
              fontWeight: 600,
              '&:hover': { backgroundColor: '#C66C23' },
            }}
          >
            Add to Sequence
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export const getStaticProps = async ({ locale }: { locale: string }) => {
  return {
    props: {
      ...(await serverSideTranslations(locale || 'en', ['common'], nextI18NextConfig as any)),
    },
  };
};
