'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Box, Typography, Button, CircularProgress, Modal } from '@mui/material';
import CFLHeader from '../../../../../../libs/cfl/components/CFLHeader';
import ProfileCard from '../../../../../../libs/cfl/components/ProfileCard';
import StatsCard from '../../../../../../libs/cfl/components/StatsCard';
import TrainerAccordion from '../../../../../../libs/cfl/components/TrainerAccordion';
import ContentProgressView from '../../../../../../libs/cfl/components/ContentProgressView';
import { useCFLTrainers } from '../../../../../../libs/cfl/hooks/useCFL';
import { useMediaQuery, useTheme } from '@mui/material';
import CFLDesktopHome from '../../../components/CFL/Desktop/CFLDesktopHome';
import { useRouter } from 'next/navigation';
import SwadhaarBottomNav from '../../../components/Swadhaar/SwadhaarBottomNav';
import SimpleModal from '@learner/components/SimpleModal/SimpleModal';
import { getUserDetails } from '@learner/utils/API/services/ProfileService';
import { currentLocationLabelKey, getDisplayLocation } from '@learner/utils/swadhaarProfile';
import { currentRoleDisplayName, ensureRoleDisplayName } from '@learner/utils/swadhaarRoles';
import { useTranslation } from '@shared-lib';
import { canOpenTeamDashboard, MY_LEARNING_PATH } from '@learner/utils/swadhaarReviewer';
import SwadhaarHomeTabs, { useSwadhaarHomeTabs } from '@learner/components/Swadhaar/SwadhaarHomeTabs';
import CFLDashboardEntries from '@learner/components/CFL/CFLDashboardEntries';
import { buildDashboardEntries, learnersOfEntry, learnerCompleted } from '@learner/utils/swadhaarDashboardPaths';

const PRIMARY = '#E6873C';

export default function CFLHomePage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [viewMode, setViewMode] = useState<'trainer' | 'content'>('trainer');
  const [tenantId, setTenantId] = useState('');
  const [username, setUsername] = useState('Priya!'); // Matched Figma "Priya!"
  const [location, setLocation] = useState('');
  const [showUpdateProfilePrompt, setShowUpdateProfilePrompt] = useState(false);
  const [desktopEditProfileOpen, setDesktopEditProfileOpen] = useState(false);
  const [userRole, setUserRole] = useState('CFL');
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(null);
  // The organisation role's display name ("Trainer", "District In-charge"), never a group role (Reviewer)
  const [roleDisplayName, setRoleDisplayName] = useState('');
  // Header tabs (My Learning / Dashboard); the server is asked again on every visit
  const homeTabs = useSwadhaarHomeTabs();

  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));

  const { trainers, groups, loading, error } = useCFLTrainers(tenantId);

  // The dashboard lists the learning paths the team is in (a course assigned on its own is listed by its name);
  // opening one shows its learners, judged by that path's courses only
  const [openEntryId, setOpenEntryId] = useState<string | null>(null);
  const entries = useMemo(() => buildDashboardEntries(trainers, groups), [trainers, groups]);
  const openEntry = entries.find((e) => e.id === openEntryId) || null;
  const showEntryList = entries.length > 0 && !openEntry;
  const shownLearners = openEntry ? learnersOfEntry(trainers, openEntry) : trainers;

  const refreshProfileData = useCallback(() => {
    setTenantId(localStorage.getItem('tenantId') || '');
    const firstName = localStorage.getItem('firstName');
    if (firstName) {
      setUsername(firstName + '!');
      const mobile = localStorage.getItem('mobileNumber') || '';
      if (mobile && firstName === mobile) {
        setShowUpdateProfilePrompt(true);
      }
    }
    // The place only ("State, District, Branch"); the designation is added where it is shown.
    // Placeholder until the profile loads; the real location comes from the user's custom fields below
    setLocation(localStorage.getItem('stateName') || '');

    const uid = localStorage.getItem('userId');
    if (uid) {
      getUserDetails(uid, true).then(profileResponse => {
        const profileData = profileResponse?.result?.userData;
        const profileLocation = getDisplayLocation(profileData);
        if (profileLocation) setLocation(profileLocation);
        if (profileData?.name) {
          setProfileImageUrl(profileData.name);
        }
      }).catch(err => console.error('Error fetching profile image:', err));
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const rawRole = localStorage.getItem('userRole') || 'CFL';
      const role = rawRole.trim().toUpperCase();
      setUserRole(role);
      setRoleDisplayName(currentRoleDisplayName());
      // A session signed in before the display name was stored: work it out (role list) and keep it
      ensureRoleDisplayName().then((name) => name && setRoleDisplayName(name));
      // The Dashboard tab: Reviewer in at least one group, or cfl / arm. Others go to My Learning.
      if (!canOpenTeamDashboard()) {
        window.location.replace(MY_LEARNING_PATH);
        return;
      }
      // Task 19: the team comes from the server scope (my-scope) in useCFLTrainers; no cohort is
      // looked up or kept in localStorage here

      refreshProfileData();
    }
  }, []);

  // Group roles change after sign-in: when the server says the Dashboard is no longer the user's, go to My Learning
  useEffect(() => {
    if (homeTabs.checked && !homeTabs.showDashboard) window.location.replace(MY_LEARNING_PATH);
  }, [homeTabs.checked, homeTabs.showDashboard]);

  // "Designation: Trainer - Trainer Location: Maharashtra, Nagpur, Kuhi" (same line as the learner home)
  const designation = roleDisplayName;
  const profileLine = [
    designation ? `${t('LEARNER_APP.PROFILE.FIELD_DESIGNATION')}: ${designation}` : '',
    location ? `${t(currentLocationLabelKey(designation))}: ${location}` : '',
  ]
    .filter(Boolean)
    .join(' - ');

  // A trainer is "completed" when every assigned course reaches the 70% threshold
  // (mirrors the learner view's 70% done gate)
  const completedCount = shownLearners.filter(learnerCompleted).length;

  if (isDesktop) {
    return (
      <>
        <CFLDesktopHome
          trainers={trainers}
          groups={groups}
          loading={loading}
          error={error}
          username={username}
          location={location}
          userRole={userRole}
          onReload={refreshProfileData}
          externalEditProfileOpen={desktopEditProfileOpen}
          onExternalEditProfileClose={() => setDesktopEditProfileOpen(false)}
          homeTabs={homeTabs}
        />
        <Modal open={showUpdateProfilePrompt} onClose={() => setShowUpdateProfilePrompt(false)}>
          <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 400, bgcolor: 'background.paper', borderRadius: 4, overflow: 'hidden', boxShadow: 24, outline: 'none' }}>
            {/* Header */}
            <Box sx={{ bgcolor: '#1C2B4A', px: 2, py: 1.5, display: 'flex', justifyContent: 'flex-end' }}>
              <Typography onClick={() => setShowUpdateProfilePrompt(false)} sx={{ color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter, sans-serif' }}>
                Close
              </Typography>
            </Box>
            {/* Body */}
            <Box sx={{ p: 3, textAlign: 'center' }}>
              <Typography sx={{ fontWeight: 700, fontStyle: "bold", fontSize: '16px', color: '#1F2937', mb: 1, fontFamily: 'Open Sans', textAlign: 'center' }}>Update Name</Typography>
              <Typography sx={{ color: '#1A1A1A', mb: 4, fontSize: 12, fontFamily: 'Open Sans' }}>Please update your profile name on the edit profile page.</Typography>
              <Button fullWidth variant="outlined" onClick={() => { setShowUpdateProfilePrompt(false); setDesktopEditProfileOpen(true); }} sx={{ borderColor: PRIMARY, color: PRIMARY, borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.5, fontSize: 15, fontFamily: 'Inter, sans-serif', '&:hover': { borderColor: PRIMARY, bgcolor: 'rgba(230,135,60,0.04)' } }}>Go to Edit Profile</Button>
            </Box>
          </Box>
        </Modal>
      </>
    );
  }

  return (
    <Box sx={{ pb: 10, bgcolor: '#fbfbfb', minHeight: '100vh' }}>
      <CFLHeader title={t('LEARNER_APP.HOME.TITLE')} />
      {/* My Learning / Dashboard */}
      <SwadhaarHomeTabs active="dashboard" tabs={homeTabs} />

      <Box sx={{ p: 2 }}>
        <ProfileCard username={username} location={profileLine} avatarUrl={profileImageUrl || undefined} />
        <StatsCard
          totalTrainers={loading ? 0 : shownLearners.length}
          completedTrainers={loading ? 0 : completedCount}
        />

        <Box sx={{ display: 'flex', gap: 1, mb: 3 }}>
          <Button
            fullWidth
            variant={viewMode === 'trainer' ? 'contained' : 'outlined'}
            onClick={() => setViewMode('trainer')}
            sx={{
              borderRadius: '20px',
              fontFamily: 'Open sans',
              fontSize: "10px",
              textTransform: 'none',
              bgcolor: viewMode === 'trainer' ? PRIMARY : 'transparent',
              borderColor: PRIMARY,
              color: viewMode === 'trainer' ? '#fff' : PRIMARY,
              fontWeight: 600,
              '&:hover': { bgcolor: viewMode === 'trainer' ? '#d67a32' : 'rgba(230,135,60,0.05)' }
            }}
          >
            {t("CFL_DASHBOARD.LEARNER_PROGRESS")}
          </Button>
          <Button
            fullWidth
            variant={viewMode === 'content' ? 'contained' : 'outlined'}
            onClick={() => setViewMode('content')}
            sx={{
              borderRadius: '20px',
              fontFamily: 'Open sans',
              fontSize: "10px",
              textTransform: 'none',
              bgcolor: viewMode === 'content' ? PRIMARY : 'transparent',
              borderColor: PRIMARY,
              color: viewMode === 'content' ? '#fff' : PRIMARY,
              fontWeight: 600,
              '&:hover': { bgcolor: viewMode === 'content' ? '#d67a32' : 'rgba(230,135,60,0.05)' }
            }}
          >
            {t("CFL_DASHBOARD.CONTENT_PROGRESS")}
          </Button>
        </Box>

        <Typography sx={{ fontFamily: 'Open Sans', fontWeight: 600, fontSize: '18px', color: '#1A1A1A', p: 2 }}>
          {viewMode === 'trainer' ? t("CFL_DASHBOARD.LEARNER_LIST") : t("CFL_DASHBOARD.CONTENT_PROGRESS")}
        </Typography>

        {!loading && !error && (
          <CFLDashboardEntries
            entries={entries}
            openEntry={openEntry}
            onOpen={setOpenEntryId}
            onBack={() => setOpenEntryId(null)}
          />
        )}

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
            <CircularProgress sx={{ color: PRIMARY }} />
          </Box>
        ) : error ? (
          <Typography color="error" align="center">{error}</Typography>
        ) : (
          <Box>
            {showEntryList ? null : viewMode === 'trainer' ? (
              shownLearners.map((trainer) => (
                <TrainerAccordion key={trainer.id} trainer={trainer} />
              ))
            ) : (
              <ContentProgressView trainers={shownLearners} />
            )}
          </Box>
        )}
      </Box>

      <SwadhaarBottomNav />
      <Modal open={showUpdateProfilePrompt} onClose={() => setShowUpdateProfilePrompt(false)}>
        <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 340, bgcolor: 'background.paper', borderRadius: 4, overflow: 'hidden', boxShadow: 24, outline: 'none' }}>
          {/* Header */}
          <Box sx={{ bgcolor: '#1C2B4A', px: 2, py: 1.5, display: 'flex', justifyContent: 'flex-end' }}>
            <Typography onClick={() => setShowUpdateProfilePrompt(false)} sx={{ color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter, sans-serif' }}>
              Close
            </Typography>
          </Box>
          {/* Body */}
          <Box sx={{ p: 3, textAlign: 'left' }}>
            <Typography sx={{ fontWeight: 700, fontStyle: "bold", fontSize: '16px', color: '#1F2937', mb: 1, fontFamily: 'Open Sans', textAlign: 'left' }}>Update Name</Typography>
            <Typography sx={{ color: '#4B5563', mb: 4, fontSize: 12, fontFamily: 'Open Sans' }}>Please update your profile name on the edit profile page.</Typography>
            <Button fullWidth variant="outlined" onClick={() => { setShowUpdateProfilePrompt(false); router.push('/edit-profile?updateName=true'); }} sx={{ borderColor: PRIMARY, color: PRIMARY, borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.5, fontSize: 15, fontFamily: 'Inter, sans-serif', '&:hover': { borderColor: PRIMARY, bgcolor: 'rgba(230,135,60,0.04)' } }}>Go to Edit Profile</Button>
          </Box>
        </Box>
      </Modal>
    </Box>
  );
}