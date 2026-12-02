import React, { useEffect, useState } from 'react';
import { Alert, Box, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'next-i18next';
import CommonDialog from '@/components/common/CommonDialog';
import { CourseDeleteImpact, deleteCourseEverywhere, getCourseDeleteImpact } from '@/services/PathwayService';
import { NEUTRAL } from '@/styles/customTheme';

interface DeleteCourseDialogProps {
  /** The course to delete; the dialog is open while this is set */
  course: { id: string; title: string } | null;
  onClose: () => void;
  /** After the course was deleted, with its title for the message */
  onDeleted: (title: string) => void;
}

/**
 * Confirms deleting a course after showing where it is used (learning path, groups, enrolled learners), then
 * takes it out of all of them and deletes it.
 */
const DeleteCourseDialog: React.FC<DeleteCourseDialogProps> = ({ course, onClose, onDeleted }) => {
  const { t } = useTranslation();
  const [impact, setImpact] = useState<CourseDeleteImpact | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const courseId = course?.id;
  useEffect(() => {
    if (!courseId) return undefined;
    let current = true;
    setImpact(null);
    setError(null);
    setLoadingImpact(true);
    getCourseDeleteImpact(courseId)
      .then((result) => current && setImpact(result))
      .catch((err) => {
        console.error('Failed to read where the course is used:', err);
        if (current) setError(t('COURSE_DELETE.IMPACT_ERROR'));
      })
      .finally(() => current && setLoadingImpact(false));
    return () => {
      current = false;
    };
  }, [courseId, t]);

  const handleConfirm = async () => {
    if (!course || !impact) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteCourseEverywhere(course.id, impact.learnerIds);
      onDeleted(course.title);
    } catch (err: any) {
      console.error('Failed to delete the course:', err);
      setError(err?.response?.data?.params?.errmsg || err?.message || t('COURSE_DELETE.ERROR'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <CommonDialog
      open={Boolean(course)}
      onClose={() => !deleting && onClose()}
      title={t('COURSE_DELETE.TITLE')}
      onConfirm={handleConfirm}
      confirmLabel={t('COURSE_DELETE.CONFIRM')}
      confirmVariant="danger"
      confirmDisabled={!impact || loadingImpact}
      loading={deleting}
      maxWidth="sm"
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
        <Typography variant="body2">{t('COURSE_DELETE.BODY', { name: course?.title })}</Typography>
        {loadingImpact && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: NEUTRAL.muted }}>
            <CircularProgress size={14} />
            <Typography variant="body2">{t('COURSE_DELETE.CHECKING')}</Typography>
          </Box>
        )}
        {impact && (
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {impact.pathway && (
              <Typography component="li" variant="body2">
                {t('COURSE_DELETE.FROM_PATH', { name: impact.pathway.name })}
              </Typography>
            )}
            {impact.groupIds.length > 0 && (
              <Typography component="li" variant="body2">
                {t('COURSE_DELETE.FROM_GROUPS', { count: impact.groupIds.length })}
              </Typography>
            )}
            {impact.learnerIds.length > 0 && (
              <Typography component="li" variant="body2">
                {t('COURSE_DELETE.LEARNERS', { count: impact.learnerIds.length })}
              </Typography>
            )}
            {!impact.pathway && impact.groupIds.length === 0 && impact.learnerIds.length === 0 && (
              <Typography component="li" variant="body2">
                {t('COURSE_DELETE.NOT_USED')}
              </Typography>
            )}
          </Box>
        )}
        <Typography variant="body2" sx={{ color: NEUTRAL.muted }}>
          {t('COURSE_DELETE.NOTE')}
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
      </Box>
    </CommonDialog>
  );
};

export default DeleteCourseDialog;
