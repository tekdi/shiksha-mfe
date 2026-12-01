'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Box, Typography, CircularProgress, useMediaQuery, useTheme } from '@mui/material';
import CFLHeader from '../../../../../../../libs/cfl/components/CFLHeader';
import ProfileCard from '../../../../../../../libs/cfl/components/ProfileCard';
import FABButton from '../../../../../../../libs/cfl/components/FABButton';
import LanguagePreferenceModal from '@learner/components/LanguagePreferenceModal/LanguagePreferenceModal';
import SwadhaarLevelAccordion from '../../../../components/Swadhaar/SwadhaarLevelAccordion';
import {
  buildSwadhaarLevels,
  fetchSwadhaarEnrolledCourses,
  getSavedCourseLanguage,
  SWADHAAR_DONE_PERCENT,
  type SwadhaarLevel,
} from '@learner/utils/API/SwadhaarService';
import { useParams, useRouter } from 'next/navigation';
import { useTranslation } from '@shared-lib';
import { getUserDetails } from '@learner/utils/API/services/ProfileService';
import { getDisplayLocation } from '@learner/utils/swadhaarProfile';
import { joinUserName } from '@learner/utils/userName';
import { profileRoleDisplayName } from '@learner/utils/swadhaarRoles';
import { isGroupReviewerOnly } from '@learner/utils/swadhaarReviewer';
import { isInMyReviewerScope } from '../../../../../../../libs/cfl/services/cflService';

const PRIMARY = '#E6873C';

export default function TrainerDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { t } = useTranslation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));

  const [tenantId, setTenantId] = useState('');
  const [userRole, setUserRole] = useState('');
  const [trainerName, setTrainerName] = useState('Trainer/CFL Incharge');
  const [trainerAvatar, setTrainerAvatar] = useState<string | undefined>(undefined);
 // Under the learner's name: their own designation and location (from their profile)
  const [cflName, setCflName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [levels, setLevels] = useState<SwadhaarLevel[]>([]);
  // Same saved preference as the learner home; the courses shown follow it
  const [selectedLanguage, setSelectedLanguage] = useState<string>('English');
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [statusData, setStatusData] = useState<any[]>([]);
  const [expandedLevelId, setExpandedLevelId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setTenantId(localStorage.getItem('tenantId') || '');
      setUserRole(localStorage.getItem('userRole')?.trim().toUpperCase() || '');
      // Try to get trainer name from query or localStorage
      const searchParams = new URLSearchParams(window.location.search);
      const nameParam = searchParams.get('name');
      const avatarParam = searchParams.get('avatarUrl');
      if (nameParam) setTrainerName(nameParam);
      if (avatarParam) setTrainerAvatar(avatarParam);
      if (id) {
        getUserDetails(id as string, true)
          .then((res) => {
            const profile = res?.result?.userData;
            if (!profile) return;
            const name = joinUserName(profile.firstName, profile.middleName, profile.lastName);
            if (name) setTrainerName(name);
            // Task 24: the organisation role's display name, not its code
            const designation = profileRoleDisplayName(profile);
            const place = getDisplayLocation(profile);
            setCflName([designation, place].filter(Boolean).join(': '));
          })
          .catch((err) => console.warn('Could not load the learner profile:', err));
      }
    }
  }, [id]);

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const trainerId = id as string;

      // Task 76: a Reviewer sees only the Learners of the groups they review
      if (isGroupReviewerOnly() && !(await isInMyReviewerScope(trainerId))) {
        router.replace('/cfl/home');
        return;
      }

      // The trainer's own enrolled courses and module progress, from the Swadhaar LMS
      // (enrollments/users-courses?userId= and courses/:id/hierarchy/tracking/:trainerId)
      setSelectedLanguage(getSavedCourseLanguage());
      const trainerCourses = await fetchSwadhaarEnrolledCourses(trainerId, getSavedCourseLanguage());
      const status = trainerCourses.flatMap((course: any) => course.trackingStatus || []);
      const levelDataList = buildSwadhaarLevels(trainerCourses, status);

      setStatusData(status);
      setLevels(levelDataList);

      // Auto-expand the course in progress, else the next one to start
      const activeLevel =
        levelDataList.find((l) => l.isUnlocked && l.completionPercentage > 0 && l.completionPercentage < SWADHAAR_DONE_PERCENT)
        || levelDataList.find((l) => l.isUnlocked && l.completionPercentage < SWADHAAR_DONE_PERCENT)
        || levelDataList[0];
      if (activeLevel) setExpandedLevelId(activeLevel.id);
    } catch (err) {
      console.error('Error loading trainer detail:', err);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  const handleLanguageSelect = async (lang: string) => {
    setSelectedLanguage(lang);
    localStorage.setItem('swadhaarLanguage', lang);
    localStorage.setItem('contentLanguage', lang);
    setLanguageModalOpen(false);
    try {
      const { updateContentLanguageInProfile } = await import('@learner/utils/API/userService');
      await updateContentLanguageInProfile(lang);
    } catch (error) {
      console.error('Failed to update content language in profile', error);
    }
    loadData();
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', height: '100dvh', alignItems: 'center', justifyContent: 'center', bgcolor: '#F9FAFB' }}>
        <CircularProgress sx={{ color: PRIMARY }} />
      </Box>
    );
  }

  const isDI = userRole === 'District Incharge';

  return (
    <Box sx={{ pb: 10, bgcolor: '#F9FAFB', minHeight: '100vh' }}>
      <CFLHeader title={isDI ? t('CFL_DASHBOARD.DISTRICT_INCHARGE') : t('CFL_DASHBOARD.TRAINER')} showBack />

      <Box sx={{ p: 2, maxWidth: isDesktop ? 900 : '100%', mx: 'auto' }}>
        <ProfileCard username={trainerName} location={cflName} avatarUrl={trainerAvatar} hideGreeting />

        <Typography variant="h6" sx={{ fontWeight: 800, mb: 2, mt: 3, color: '#1C2B4A', fontSize: '16px', fontFamily: 'Inter, sans-serif' }}>
          {t("CFL_DASHBOARD.CONTENT_PROGRESS")}
        </Typography>

        {levels.length > 0 ? (
          <Box>
            {levels.map((level) => (
              <SwadhaarLevelAccordion
                key={level.id}
                levelId={level.id}
                levelName={level.name}
                completedModules={level.completedModules}
                totalModules={level.totalModules}
                completionPercentage={level.completionPercentage}
                isUnlocked={level.isUnlocked}
                isExpanded={expandedLevelId === level.id}
                onToggle={() => setExpandedLevelId(expandedLevelId === level.id ? null : level.id)}
                statusData={statusData}
                onModuleClick={(mid) => {
                  router.push(`/learn/${level.id}/${mid}?trainerId=${id}&isCFL=true&name=${encodeURIComponent(trainerName)}&avatarUrl=${encodeURIComponent(trainerAvatar || '')}`);
                }}
                modules={level.rawChildren}
                selectedLanguage={selectedLanguage}
                onChangeLanguage={() => setLanguageModalOpen(true)}
              />
            ))}
          </Box>
        ) : (
          <Typography align="center" color="textSecondary" sx={{ py: 5 }}>
            {t("CFL_DASHBOARD.NO_COURSE_DATA_FOUND_FOR_THIS_TRAINER")}
          </Typography>
        )}
      </Box>

      <LanguagePreferenceModal
        open={languageModalOpen}
        onClose={() => setLanguageModalOpen(false)}
        onSelect={handleLanguageSelect}
        selectedLanguage={selectedLanguage}
      />

      <FABButton trainerId={id as string} trainerName={trainerName} avatarUrl={trainerAvatar} />
    </Box>
  );
}
