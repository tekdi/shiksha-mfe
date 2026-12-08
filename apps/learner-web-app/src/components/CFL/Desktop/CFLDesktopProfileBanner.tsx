'use client';

import React from 'react';
import { currentLocationLabelKey } from '@learner/utils/swadhaarProfile';
import { currentRoleDisplayName } from '@learner/utils/swadhaarRoles';
import { Box, Typography } from '@mui/material';
import ProfileAvatar from '@learner/components/Profile/ProfileAvatar';
import { useTranslation } from '@shared-lib';

const PRIMARY = '#E6873C';
const DARK_NAV = '#1C2B4A';

interface CFLDesktopProfileBannerProps {
  userName: string;
  location: string;
  totalTrainers: number;
  completedTrainers: number;
  profileImageUrl?: string | null;
  onProfileClick?: () => void;
  userRole?: string;
  trainers?: any[];
  /** The opened learning path (or course): its name is shown with the area information */
  contextLabel?: string;
}

const CFLDesktopProfileBanner: React.FC<CFLDesktopProfileBannerProps> = ({
  userName, location, totalTrainers, completedTrainers, profileImageUrl, onProfileClick, contextLabel,
}) => {
  const { t } = useTranslation();
  // The organisation role's display name ("Trainer", "District In-charge"), never a group role (Reviewer)
  const designation =
    currentRoleDisplayName() || (userRole === 'ARM' ? 'ARM' : userRole === 'TRAINER' ? 'Trainer' : t('CFL_DASHBOARD.DISTRICT_INCHARGE'));
  // The user's place from their profile ("State, District, Branch")
  const placeName = location.trim();
  const getInitials = (name: string) => {
    if (!name) return 'U';
    return name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  };

  return (
    <Box
      id="cfl-desktop-profile-banner"
      sx={{
        bgcolor: DARK_NAV,
        borderRadius: '16px',
        p: 2.5,
        display: 'flex',
        alignItems: 'center',
        gap: 3,
        mb: 4,
        boxShadow: '0 8px 32px rgba(28,43,74,0.15)',
      }}
    >
      {/* Avatar */}
      <Box
        onClick={onProfileClick}
        sx={{ cursor: 'pointer', flexShrink: 0, transition: 'transform 0.2s', '&:hover': { transform: 'scale(1.05)' } }}
      >
        <ProfileAvatar
          initials={getInitials(userName)}
          imageUrl={profileImageUrl}
          size={64}
          primaryColor={PRIMARY}
        />
      </Box>

      {/* Name + Location */}
      <Box sx={{ flex: 1 }}>
        <Typography sx={{ fontFamily: 'Open Sans', fontWeight: 700, fontStyle: 'bold', fontSize: 15, color: '#fff', lineHeight: 1.2 }}>
          {t('LEARNER_APP.HOME.GREETING', { name: userName })}
        </Typography>
        <Typography sx={{ fontFamily: 'Inter', fontSize: 11, fontWeight: 400, color: 'rgba(255,255,255,0.6)', mt: 0.5 }}>
         {t('LEARNER_APP.PROFILE.FIELD_DESIGNATION')}: {designation}
          {placeName ? ` - ${t(currentLocationLabelKey(designation))}: ${placeName}` : ''}
        </Typography>
        {/* {contextLabel && (
          <Typography sx={{ fontFamily: 'Open Sans', fontSize: 13, fontWeight: 700, color: '#fff', mt: 0.75 }}>
            {contextLabel}
          </Typography>
        )} */}
      </Box>

      {/* Stats Boxes */}
      <Box sx={{ display: 'flex', gap: 2 }}>
        {/* Total Trainers Box */}
        <Box
          sx={{
            bgcolor: '#fff',
            borderRadius: '12px',
            p: 2,
            minWidth: 100,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            border: `1px solid ${PRIMARY}44`
          }}
        >
          <Typography sx={{ color: '#1A1A1A', fontWeight: 700, fontSize: 20, lineHeight: 1, fontFamily: "Inter" }}>
            {totalTrainers}
          </Typography>
          <Typography sx={{ color: '#999999', fontSize: 8, fontWeight: 400, mt: 0.5, whiteSpace: 'nowrap', fontFamily: "Inter" }}>
            {t("CFL_DASHBOARD.LEARNERS")}
          </Typography>
        </Box>

        {/* Completed Trainers Box */}
        <Box
          sx={{
            bgcolor: '#fff',
            borderRadius: '12px',
            p: 2,
            minWidth: 120,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            border: `1px solid ${PRIMARY}44`
          }}
        >
          <Typography sx={{ color: '#1A1A1A', fontWeight: 700, fontSize: 20, lineHeight: 1, fontFamily: "Inter" }}>
            {completedTrainers}/{totalTrainers}
          </Typography>
          <Typography sx={{ color: '#999999', fontSize: 8, fontWeight: 400, mt: 0.5, lineHeight: 1.2, fontFamily: "Inter" }}>
            {t("CFL_DASHBOARD.LEARNERS_COMPLETED_NEW_CONTENT")}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
};

export default CFLDesktopProfileBanner;
