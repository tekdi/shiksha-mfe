'use client';

import React, { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { useRouter } from 'next/navigation';
import { useTranslation } from '@shared-lib';
import {
  canOpenMyLearning,
  canOpenTeamDashboard,
  DASHBOARD_PATH,
  GroupRoleFlags,
  MY_LEARNING_PATH,
  refreshGroupRoles,
  storedGroupRoleFlags,
} from '@learner/utils/swadhaarReviewer';

const PRIMARY = '#E6873C';

export type SwadhaarHomeTab = 'learning' | 'dashboard';

export interface SwadhaarHomeTabsState extends GroupRoleFlags {
  showLearning: boolean;
  showDashboard: boolean;
  /** True once the server answered (or could not be asked); before that the remembered answer is used */
  checked: boolean;
}

const tabsFrom = (flags: GroupRoleFlags, checked: boolean): SwadhaarHomeTabsState => ({
  ...flags,
  showLearning: canOpenMyLearning(flags.isLearner, flags.isReviewer),
  showDashboard: canOpenTeamDashboard(flags.isReviewer),
  checked,
});

/**
 * Which header tabs the user has: the remembered group roles at once, then the server's answer
 * (GET cohortmember/my-groups) on every visit, since group roles change after sign-in.
 */
export const useSwadhaarHomeTabs = (): SwadhaarHomeTabsState => {
  // Nothing from localStorage in the first render (it must match the server render); the effect fills it in
  const [state, setState] = useState<SwadhaarHomeTabsState>({
    isLearner: false,
    isReviewer: false,
    showLearning: false,
    showDashboard: false,
    checked: false,
  });
  useEffect(() => {
    let active = true;
    setState(tabsFrom(storedGroupRoleFlags(), false));
    refreshGroupRoles().then((flags) => {
      if (active) setState(tabsFrom(flags, true));
    });
    return () => {
      active = false;
    };
  }, []);
  return state;
};

interface SwadhaarHomeTabsProps {
  active: SwadhaarHomeTab;
  /** desktop: inside the page header; mobile: a full-width bar under the header */
  variant?: 'mobile' | 'desktop';
  /** The tabs the page already worked out (useSwadhaarHomeTabs); worked out here when not given */
  tabs?: SwadhaarHomeTabsState;
}

/**
 * "My Learning" / "Dashboard" header tabs, shared by the learner home and the team dashboard
 * (mobile and desktop). Only the tabs the user has are shown.
 */
const SwadhaarHomeTabs: React.FC<SwadhaarHomeTabsProps> = ({ active, variant = 'mobile', tabs }) => {
  const own = useSwadhaarHomeTabs();
  const state = tabs || own;
  const router = useRouter();
  const { t } = useTranslation();

  const items: { key: SwadhaarHomeTab; label: string; path: string; icon: React.ReactNode }[] = [];
  if (state.showLearning || active === 'learning') {
    items.push({
      key: 'learning',
      label: t('LEARNER_APP.HOME.MY_LEARNING'),
      path: MY_LEARNING_PATH,
      icon: <SchoolOutlinedIcon sx={{ fontSize: 20 }} />,
    });
  }
  if (state.showDashboard || active === 'dashboard') {
    items.push({
      key: 'dashboard',
      label: t('LEARNER_APP.HOME.DASHBOARD'),
      path: DASHBOARD_PATH,
      icon: <InsightsOutlinedIcon sx={{ fontSize: 20 }} />,
    });
  }

  const isDesktop = variant === 'desktop';

  return (
    <Box
      id="swadhaar-home-tabs"
      role="tablist"
      sx={{
        display: 'flex',
        alignItems: 'stretch',
        gap: isDesktop ? 1 : 0,
        bgcolor: '#fff',
        ...(isDesktop ? {} : { borderBottom: '1px solid #F3F4F6', px: 2 }),
      }}
    >
      {items.map((item) => {
        const selected = item.key === active;
        return (
          <Box
            key={item.key}
            id={`swadhaar-home-tab-${item.key}`}
            role="tab"
            aria-selected={selected}
            tabIndex={0}
            onClick={() => {
              if (!selected) router.push(item.path);
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !selected) router.push(item.path);
            }}
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.75,
              flex: isDesktop ? 'none' : 1,
              px: isDesktop ? 2 : 1,
              py: isDesktop ? 1 : 1.25,
              cursor: selected ? 'default' : 'pointer',
              color: selected ? PRIMARY : '#6B7280',
              borderBottom: `3px solid ${selected ? PRIMARY : 'transparent'}`,
              transition: 'color 0.15s, border-color 0.15s',
              '&:hover': selected ? {} : { color: '#1F2937' },
            }}
          >
            {item.icon}
            <Typography
              sx={{
                fontFamily: 'Open Sans',
                fontSize: isDesktop ? 15 : 13,
                fontWeight: selected ? 700 : 600,
                color: 'inherit',
                whiteSpace: 'nowrap',
              }}
            >
              {item.label}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
};

export default SwadhaarHomeTabs;
