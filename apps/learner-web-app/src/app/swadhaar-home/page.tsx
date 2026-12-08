'use client';

import { getProfilePhotoUrl, getDisplayLocation, currentLocationLabelKey } from '@learner/utils/swadhaarProfile';
import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  Box, Typography, CircularProgress, Badge, Collapse, Button, useMediaQuery, useTheme, Modal, LinearProgress
} from '@mui/material';
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined';
import { canOpenMyLearning, DASHBOARD_PATH } from '@learner/utils/swadhaarReviewer';
import SwadhaarHomeTabs, { useSwadhaarHomeTabs } from '@learner/components/Swadhaar/SwadhaarHomeTabs';
import { ensureRoleDisplayName } from '@learner/utils/swadhaarRoles';
import { SwadhaarDesktopHome } from '@learner/components/Swadhaar/Desktop';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import { useRouter } from 'next/navigation';
import { checkAuth } from '@shared-lib-v2/utils/AuthService';
import { useTenant } from '@learner/context/TenantContext';
import SwadhaarBottomNav from '@learner/components/Swadhaar/SwadhaarBottomNav';
import SimpleModal from '@learner/components/SimpleModal/SimpleModal';
import AlertsCarousel from '@learner/components/AlertsCarousel/AlertsCarousel';
import SwadhaarLevelAccordion from '@learner/components/Swadhaar/SwadhaarLevelAccordion';
import SwadhaarLearningPaths from '@learner/components/Swadhaar/SwadhaarLearningPaths';
import { groupLevelsByPath, resolveLearningView } from '@learner/utils/swadhaarLearningPaths';
import ProfileAvatar from '@learner/components/Profile/ProfileAvatar';
import LanguagePreferenceModal, { SupportedLanguage } from '@learner/components/LanguagePreferenceModal/LanguagePreferenceModal';
import {
  fetchSwadhaarLevelCourses,
  trackCourseClick,
} from '@learner/utils/API/SwadhaarService';
import {
  getAlerts,
  getUnreadCount,
  addAlert,
  updateAlertLockStates,
  detectNewContent,
  fetchAndSyncAlerts,
  markAsRead,
  AlertCard,
} from '@learner/utils/alertsStore';
import { sendCourseCompleteNotification, markNotificationsRead } from '@learner/utils/API/NotificationService';
import { useTranslation } from '@shared-lib';
import { telemetryFactory } from '@learner/utils/telemtery';

const PRIMARY = '#E6873C';
const SUCCESS = '#4CAF50';

/**
 * Recursive lesson count calculation: returns total lessons and completed lessons count.
 */
const calculateNodeLessons = (node: any, statusList: any[]): { total: number; completed: number } => {
  const id = node.identifier || node.id;
  if (!node.children || node.children.length === 0) {
    const s = statusList.find((d: any) => d.contentId === id);
    const perc = s?.completionPercentage ?? (s?.status === 2 ? 100 : 0);
    return { total: 1, completed: perc / 100 };
  }
  let total = 0;
  let completed = 0;
  node.children.forEach((child: any) => {
    const res = calculateNodeLessons(child, statusList);
    total += res.total;
    completed += res.completed;
  });
  return { total, completed };
};

/**
 * Recursive progress calculation: aggregates completion from leaf nodes up to the current node.
 * Now uses lesson-based calculation for more accurate "actual" progress.
 */
const calculateNodeCompletion = (node: any, statusList: any[]): number => {
  const { total, completed } = calculateNodeLessons(node, statusList);
  return total > 0 ? (completed / total) * 100 : 0;
};

export default function SwadhaarHomePage() {
  const router = useRouter();
  const { tenant } = useTenant();
  const { t } = useTranslation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Every course of the learner (sorted by learning path, then step); what is shown depends on the chosen tab and path
  const [allLevels, setAllLevels] = useState<any[]>([]);
  // The open tab: a learning path's id or 'individual' (the first path while none is picked)
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<AlertCard[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // ── Language preference state ──
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguage | null>(null);
  // Stores the navigation callback to execute after language selection
  const pendingNavigationRef = useRef<(() => void) | null>(null);
  // Forward ref for loadData so handleLanguageSelect can call it safely
  const loadDataRef = useRef<(silent?: boolean) => void>(() => { });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const unreadAlerts = getAlerts().filter(a => !a.isRead);
      setAlerts(unreadAlerts.slice(0, 3));
      setUnreadCount(unreadAlerts.length);

      // Restore saved language preference
      let rawSavedLang = localStorage.getItem('swadhaarLanguage') || localStorage.getItem('contentLanguage');
      if (!rawSavedLang) {
        rawSavedLang = 'English';
        localStorage.setItem('swadhaarLanguage', rawSavedLang);
        localStorage.setItem('contentLanguage', rawSavedLang);
      }
      let normLang: SupportedLanguage = 'English';
      const norm = rawSavedLang.toLowerCase();
      if (['marathi', 'mr'].includes(norm)) normLang = 'Marathi';
      else if (['hindi', 'hi'].includes(norm)) normLang = 'Hindi';
      else if (['english', 'en'].includes(norm)) normLang = 'English';
      setSelectedLanguage(normLang);
    }
  }, []);
  const [userName, setUserName] = useState('');
  const [designation, setDesignation] = useState('');
  const [location, setLocation] = useState('');
  const [viewMore, setViewMore] = useState(false);
  const [expandedActive, setExpandedActive] = useState(true);
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(null);
  const [showUpdateProfilePrompt, setShowUpdateProfilePrompt] = useState(false);
  const [desktopEditProfileOpen, setDesktopEditProfileOpen] = useState(false);

  const getInitials = (name: string) => {
    if (!name) return "U";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  };

  React.useLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      if (!checkAuth()) {
        window.location.replace('/swadhaar-login');
      } else if (!canOpenMyLearning()) {
        // No "My Learning" tab (Reviewer only, or cfl / arm not learning in any group): the Dashboard tab
        window.location.replace(DASHBOARD_PATH);
      }
    }
  }, [router]);

  // Header tabs (My Learning / Dashboard). Group roles change after sign-in, so the server is asked again
  // on every visit; when My Learning is no longer the user's, they go to the Dashboard.
  const homeTabs = useSwadhaarHomeTabs();
  useEffect(() => {
    if (homeTabs.checked && !homeTabs.showLearning) window.location.replace(DASHBOARD_PATH);
  }, [homeTabs.checked, homeTabs.showLearning]);

  // ── Language helpers ──
  const handleCourseCardClick = useCallback((navigate: () => void) => {
    const rawSavedLang = typeof window !== 'undefined'
      ? (localStorage.getItem('swadhaarLanguage') || localStorage.getItem('contentLanguage'))
      : null;
    if (!selectedLanguage && !rawSavedLang) {
      pendingNavigationRef.current = navigate;
      setLanguageModalOpen(true);
    } else {
      navigate();
    }
  }, [selectedLanguage]);

  const handleLanguageSelect = useCallback(async (lang: SupportedLanguage) => {
    setSelectedLanguage(lang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('swadhaarLanguage', lang);
      localStorage.setItem('contentLanguage', lang);
    }
    setLanguageModalOpen(false);

    try {
      const { updateContentLanguageInProfile } = await import('@learner/utils/API/userService');
      await updateContentLanguageInProfile(lang);
    } catch (error) {
      console.error('Failed to update content language in profile', error);
    }

    loadDataRef.current(true);

    if (pendingNavigationRef.current) {
      // pendingNavigationRef.current();
      pendingNavigationRef.current = null;
    }
  }, []);

  const loadData = useCallback(async (silent = false) => {
    loadDataRef.current = (s = false) => loadData(s);
    try {
      if (!silent) setIsLoading(true);
      setError(null);

      const userId = localStorage.getItem('userId') || '';
      const storedName = localStorage.getItem('firstName') || localStorage.getItem('name') || 'Trainer';
      const tenantId = localStorage.getItem('tenantId') || tenant?.tenantId || '';
      setUserName(storedName);
      // Task 24: the organisation role's display name, stored at sign-in (worked out here for older sessions)
      // (never a group role such as Learner / Reviewer)
      const role = (await ensureRoleDisplayName()) || localStorage.getItem('userRole') || 'Trainer';

      setDesignation(['learner', 'reviewer'].includes(role.toLowerCase()) ? 'Trainer' : role);

      let currentMobile = (localStorage.getItem('mobileNumber') || '').trim();
      let currentFirstName = (localStorage.getItem('firstName') || '').trim();
      let currentLastName = (localStorage.getItem('lastName') || '').trim();

      if (userId) {
        try {
          const { getUserDetails } = await import('@learner/utils/API/services/ProfileService');
          const { setLocalStorageFromCustomFields } = await import('@learner/utils/API/userService');
          const profileResponse = await getUserDetails(userId, true);
          const profileData = profileResponse?.result?.userData;
          if (profileData?.customFields) {
            setLocalStorageFromCustomFields(profileData.customFields);
          }
          // The photo URL is stored in the `name` field by the uploadProfilePhoto flow
          // The profile read may not return the photo, so the URL saved at upload time is the fallback
          setProfileImageUrl(getProfilePhotoUrl(profileData));
          setLocation(getDisplayLocation(profileData));
          if (profileData?.firstName) {
            const fnStr = String(profileData.firstName);
            setUserName(fnStr);
            currentFirstName = fnStr.trim();
          }
          if (profileData?.lastName) {
            currentLastName = String(profileData.lastName).trim();
          }
          if (profileData?.mobile != null) {
            currentMobile = String(profileData.mobile).trim();
          }
        } catch (e) {
          console.error('Error fetching user profile image from API:', e);
        }
      }

      console.log('Mobile Check Data:', { currentMobile, currentFirstName, currentLastName });

      const needsUpdate =
        (currentMobile && (currentFirstName === currentMobile || currentLastName === currentMobile)) ||
        (/^\d+$/.test(currentFirstName) && currentFirstName.length >= 10);

      if (needsUpdate) {
        setShowUpdateProfilePrompt(true);
      }

      const savedLang = typeof window !== 'undefined'
        ? (localStorage.getItem('swadhaarLanguage') || localStorage.getItem('contentLanguage') || 'English')
        : 'English';
      const levelCourses = await fetchSwadhaarLevelCourses(savedLang);
      if (!levelCourses || levelCourses.length === 0) {
        // A successful call with no courses means nothing is assigned yet; a failed call throws to the catch below
        setError(t('LEARNER_APP.HOME.NO_COURSES'));
        setIsLoading(false);
        return;
      }

      // Lesson progress comes with the course hierarchy from the LMS
      let status: any[] = levelCourses.flatMap((level: any) => level.trackingStatus || []);

      // Apply sessionStorage progress guard so that lessons the backend auto-completed
      // prematurely still show their locally-tracked in-progress percentage here.
      try {
        const raw = sessionStorage.getItem('swadhaar_progress_guard');
        const guard: Record<string, { percentage: number; status: number }> = raw ? JSON.parse(raw) : {};
        status = status.map(item => {
          const sessionEntry = guard[item.contentId];
          if (sessionEntry && sessionEntry.status === 1 && item.status === 2) {
            return { ...item, status: 1, completionPercentage: sessionEntry.percentage };
          }
          return item;
        });
      } catch { /* sessionStorage unavailable (SSR) */ }

      setStatusData(status);

      // Recursive filter: removes nodes (Levels, Modules, Subtopics) that do not contain any lessons
      const filterHierarchy = (items: any[], isTopLevel = true): any[] => {
        return items
          .map((item) => {
            if (item.children && item.children.length > 0) {
              const filteredChildren = filterHierarchy(item.children, false);
              return { ...item, children: filteredChildren };
            }
            return item;
          })
          .filter((item) => {
            const isContainer = item.mimeType === 'application/vnd.ekstep.content-collection' ||
              item.contentType === 'CourseUnit' ||
              item.contentType === 'TextBookUnit';
            if (item.children && item.children.length > 0) {
              return true;
            }
            if (isTopLevel) {
              return true;
            }
            return !isContainer;
          });
      };

      const filteredLevelCourses = filterHierarchy(levelCourses);


      // Map dynamic levels from search API results based on filtered hierarchy
      const levelDataList = filteredLevelCourses.map((course: any, idx: number, filteredLevels: any[]) => {
        const children = course?.children || [];

        const moduleDetails = children.map((m: any) => {
          const modulePerc = calculateNodeCompletion(m, status);
          return { isModuleComplete: Math.round(modulePerc) >= 70, modulePerc };
        });

        const levelStats = calculateNodeLessons(course, status);
        const levelPerc = levelStats.total > 0 ? (levelStats.completed / levelStats.total) * 100 : 0;

        // Store calculated completion for next level's check
        (course as any).calculatedCompletion = levelPerc;

        // Fixed unlock logic: a course is unlocked if:
        // 1. It's the first course, OR
        // 2. The previous course is >= 70% complete, OR
        // 3. It already has progress > 0% (in-progress or completed)
        // The unlock chain runs inside a learning path: the first course of a path starts open, and a course
        // assigned on its own (no path) has no sequence, so it is always open.
        const previous: any = filteredLevels[idx - 1];
        const startsPath = !course.pathwayId || idx === 0 || previous?.pathwayId !== course.pathwayId;
        const previousCompleted = startsPath || Math.round(previous?.calculatedCompletion || 0) >= 70;
        const isUnlocked = previousCompleted;

        const completedModulesCount = isUnlocked ? moduleDetails.filter((md: any) => md.isModuleComplete).length : 0;
        const displayPerc = isUnlocked ? Math.round(levelPerc) : 0;

        return {
          id: course.identifier,
          name: course.name,
          description: course.description,
          completedModules: completedModulesCount,
          totalModules: children.length,
          completionPercentage: displayPerc,
          isUnlocked,
          rawChildren: children,
          pathwayId: course.pathwayId,
          pathwayName: course.pathwayName,
          individuallyAssigned: course.individuallyAssigned,
        };
      });

      setAllLevels(levelDataList);

      // ── Component 4: ID-based new content detection ──
      // const newContentItems = detectNewContent(
      //   filteredLevelCourses.map((c: any) => ({ id: c.identifier, name: c.name, children: c.children || [] }))
      // );
      // Seed alerts for newly detected content
      // newContentItems.forEach((item) => {
      // const isCourseLocked = !levelDataList.find((l: any) => l.id === item.courseId)?.isUnlocked;
      // addAlert({
      //   id: `new-${item.type}-${item.contentId}`,
      //   type: item.type === 'quiz' ? 'quiz' : 'content',
      //   title: item.type === 'quiz' ? 'New Quiz Available' : 'New Content Reminder',
      //   message: `New ${item.type} added in ${item.name}`,
      //   timestamp: new Date().toISOString(),
      //   isRead: false,
      //   actionUrl: `/learn/${item.courseId}`,
      //   locked: isCourseLocked,
      //   lockedMessage: isCourseLocked ? 'Complete previous course to unlock.' : undefined,
      //   metadata: { courseId: item.courseId },
      // });
      // });

      // ── Component 6: Quiz reminder trigger ──
      // const findQuizNodes = (children: any[]): any[] => {
      //   const quizzes: any[] = [];
      //   for (const child of children || []) {
      //     if (child.mimeType?.includes('questionset') || child.primaryCategory === 'Practice Question Set') {
      //       quizzes.push(child);
      //     }
      //     if (child.children) quizzes.push(...findQuizNodes(child.children));
      //   }
      //   return quizzes;
      // };

      // levelDataList.forEach((level: any) => {
      //   if (!level.isUnlocked) return;
      //   const quizNodes = findQuizNodes(level.rawChildren);
      //   quizNodes.forEach((quiz: any) => {
      //     const quizStatus = status.find((s: any) => s.contentId === quiz.identifier);
      //     if (!quizStatus || quizStatus.status !== 2) {
      //       addAlert({
      //         id: `quiz-reminder-${quiz.identifier}`,
      //         type: 'quiz',
      //         title: 'Quiz Reminder',
      //         message: `You have a pending quiz in ${level.name}`,
      //         timestamp: new Date().toISOString(),
      //         isRead: false,
      //         actionUrl: `/learn/${level.id}`,
      //         locked: false,
      //         metadata: { courseId: level.id },
      //       });
      //     }
      //   });
      // });

      // ── Component 7: Course completion reminder ──
      // levelDataList.forEach((level: any) => {
      //   if (level.completionPercentage >= 100) {
      //     addAlert({
      //       id: `completion-${level.id}`,
      //       type: 'completion',
      //       title: `${level.name} Completed`,
      //       message: 'Congratulations! Download your certificate.',
      //       timestamp: new Date().toISOString(),
      //       isRead: false,
      //       actionUrl: '/profile',
      //       locked: false,
      //       metadata: { courseId: level.id },
      //     });
      //     // Fire server-side notification (fire-and-forget)
      //     sendCourseCompleteNotification(userId, level.name, storedName).catch(() => {});
      //   }
      // });

      // ── Component 3: Sync alert lock states based on course unlock status ──
      // const updatedAlerts = updateAlertLockStates(levelDataList);
    } catch (err) {
      setError(t('LEARNER_APP.HOME.LOAD_ERROR'));
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [tenant, t]);

  const handleAlertClick = async (alert: AlertCard) => {
    // Mark locally
    markAsRead(alert.id);

    // Update local state immediately
    const updatedAlerts = getAlerts().filter(a => !a.isRead);
    setAlerts(updatedAlerts.slice(0, 3));
    setUnreadCount(updatedAlerts.length);

    // Mark on server
    const userId = typeof window !== 'undefined' ? localStorage.getItem('userId') || '' : '';
    if (userId) {
      markNotificationsRead(userId, [alert.id]).catch(() => { });
    }

    // Navigate to actionUrl or detail page
    if (alert.actionUrl) {
      router.push(alert.actionUrl);
    } else {
      router.push(`/alerts/${alert.id}`);
    }
  };

  useEffect(() => {
    loadData();
    telemetryFactory.impression({
      edata: {
        type: 'workflow',
        subtype: '',
        pageid: 'home',
        uri: '/swadhaar-home'
      }
    });
  }, [loadData]);

  useEffect(() => {
    // Sync alerts from API on mount and periodically
    const userId = typeof window !== 'undefined' ? localStorage.getItem('userId') : null;
    if (userId) {
      const syncAlerts = () => {
        fetchAndSyncAlerts(userId).then(() => {
          const unread = getUnreadCount();
          setUnreadCount(unread);
          setAlerts(getAlerts().filter(a => !a.isRead).slice(0, 3));
        }).catch(() => { });
      };

      syncAlerts(); // initial fetch
      const intervalId = setInterval(syncAlerts, 10000); // poll every 15s
      return () => clearInterval(intervalId);
    }
  }, []);

  // One entry per learning path, and the courses assigned on their own (tab "Individual Courses")
  const grouped = useMemo(() => groupLevelsByPath(allLevels), [allLevels]);
  const view = useMemo(() => resolveLearningView(grouped, selectedTabId), [grouped, selectedTabId]);
  const levels = view.levels;
  // Prioritize in-progress courses (progress > 0 and < 70) over not-started ones
  const activeLevel =
    levels.find((l) => l.isUnlocked && l.completionPercentage > 0 && l.completionPercentage < 70)
    || levels.find((l) => l.isUnlocked && l.completionPercentage < 70)
    || levels[0]
    || null;
  const learningNav = view.showTabs ? (
    <SwadhaarLearningPaths
      paths={grouped.paths}
      hasIndividual={grouped.individual.length > 0}
      activeTabId={view.activeTabId}
      onTabChange={setSelectedTabId}
      openPath={view.openPath}
    />
  ) : null;

  if (isLoading) {
    return <Box sx={{ display: 'flex', height: '100dvh', alignItems: 'center', justifyContent: 'center', bgcolor: '#F9FAFB' }}><CircularProgress sx={{ color: PRIMARY }} /></Box>;
  }

  // ── Desktop branch ────────────────────────────────────────
  if (isDesktop) {
    return (
      <>
        <SwadhaarDesktopHome
          levels={levels}
          activeLevel={activeLevel}
          pathNav={learningNav}
          statusData={statusData}
          alerts={alerts}
          unreadCount={unreadCount}
          userName={userName}
          designation={designation}
          location={location}
          profileImageUrl={profileImageUrl}
          isLoading={false}
          error={error}
          onAlertClick={handleAlertClick}
          onReload={loadData}
          externalEditProfileOpen={desktopEditProfileOpen}
          onExternalEditProfileClose={() => setDesktopEditProfileOpen(false)}
          onBeforeNavigate={handleCourseCardClick}
          selectedLanguage={selectedLanguage}
          onLanguageClick={() => setLanguageModalOpen(true)}
          homeTabs={homeTabs}
        />

        {/* ── Language Preference Modal (desktop) ── */}
        <LanguagePreferenceModal
          open={languageModalOpen}
          onClose={() => {
            setLanguageModalOpen(false);
            pendingNavigationRef.current = null;
          }}
          onSelect={handleLanguageSelect}
          selectedLanguage={selectedLanguage}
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
              <Typography sx={{ color: '#4B5563', mb: 4, fontSize: 12, fontFamily: 'Open Sans' }}>Please update your profile name on the edit profile page.</Typography>
              <Button fullWidth variant="outlined" onClick={() => { setShowUpdateProfilePrompt(false); setDesktopEditProfileOpen(true); }} sx={{ borderColor: PRIMARY, color: PRIMARY, borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.5, fontSize: 15, fontFamily: 'Inter, sans-serif', '&:hover': { borderColor: PRIMARY, bgcolor: 'rgba(230,135,60,0.04)' } }}>Go to Edit Profile</Button>
            </Box>
          </Box>
        </Modal>
      </>
    );
  }

  const renderMobileLevelCard = (level: any) => {
    const isCompleted =
      level.completionPercentage >= 70 && level.totalModules > 0 && level.completedModules >= level.totalModules;
    const isLocked = !level.isUnlocked;
    const perc = Math.round(level.completionPercentage);
    // An individually assigned path: its name above its courses
    const pathCaption = level.individuallyAssigned && level.pathwayId ? level.pathwayName || 'Learning path' : '';
    return (
      <React.Fragment key={level.id}>
      {pathCaption && (
        <Typography sx={{ color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: 700, fontFamily: 'Inter, sans-serif', mb: 0.5 }}>
          {pathCaption}
        </Typography>
      )}
      <Box
        sx={{
          bgcolor: 'rgba(255, 255, 255, 0.06)',
          border: isLocked ? 'none' : (isCompleted ? 'none' : `1px solid ${PRIMARY}`),
          borderRadius: '10px',
          px: 2,
          py: 1.5,
          mb: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <Box sx={{ flexShrink: 0 }}>
          <Box
            sx={{
              width: 34, height: 34, borderRadius: '50%',
              bgcolor: isLocked ? 'transparent' : (isCompleted ? SUCCESS : PRIMARY),
              border: isLocked ? '1.5px solid #6B7280' : 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              position: 'relative',
              boxShadow: isCompleted ? '0 0 8px rgba(76,175,80,0.3)' : (isLocked ? 'none' : '0 0 8px rgba(230,135,60,0.3)'),
              overflow: 'hidden'
            }}
          >
            {isLocked ? (
              <LockRoundedIcon sx={{ fontSize: 18, color: '#6B7280', position: 'relative', zIndex: 1 }} />
            ) : (
              <>
                <Box sx={{ position: 'absolute', width: 10, height: 10, bgcolor: '#FFFFFF', borderRadius: '50%', top: '42%', left: '50%', transform: 'translate(-50%, -50%)' }} />
                <img
                  src={'/assets/images/badge-incomplete.png'}
                  alt="badge"
                  style={{ width: 22, height: 22, objectFit: 'contain', flexShrink: 0, position: 'relative', zIndex: 1 }}
                />
              </>
            )}
          </Box>
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 13, color: '#FFFFFF', fontFamily: 'Inter', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {level.name}
          </Typography>
          {!isLocked && (
            <Box sx={{ width: '100%', mt: 0.8 }}>
              <LinearProgress
                variant="determinate"
                value={Math.min(perc, 100)}
                sx={{
                  height: 4.5,
                  borderRadius: 3,
                  bgcolor: 'rgba(255,255,255,0.1)',
                  '& .MuiLinearProgress-bar': {
                    bgcolor: isCompleted ? SUCCESS : PRIMARY,
                    borderRadius: 3,
                  },
                }}
              />
            </Box>
          )}
        </Box>
        <Box sx={{ flexShrink: 0, minWidth: 32, textAlign: 'right' }}>
          {!isLocked && (
            <Typography sx={{ fontWeight: 700, fontSize: 11, color: isCompleted ? SUCCESS : '#FFFFFF', fontFamily: 'Inter' }}>
              {perc}%
            </Typography>
          )}
        </Box>
      </Box>
      </React.Fragment>
    );
  };

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: '#F9FAFB', pb: 10, display: 'flex', flexDirection: 'column', overflowX: 'hidden' }}>
      {/* Header */}
      <Box sx={{ bgcolor: '#fff', px: 2, py: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 100, borderBottom: '1px solid #F3F4F6' }}>
        <Typography sx={{ fontWeight: 800, fontSize: 18, color: 'text.primary', fontFamily: 'Inter, sans-serif' }}>{t('LEARNER_APP.HOME.TITLE')}</Typography>
        <Box onClick={() => router.push('/alerts')} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer' }}>
          <Badge
            variant="dot"
            invisible={unreadCount === 0}
            sx={{
              '& .MuiBadge-badge': {
                backgroundColor: '#EF4444',
                width: 8,
                height: 8,
                borderRadius: '50%',
                top: 6,
                right: 4,
                boxShadow: '0 0 0 1px #FFFFFF'
              }
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <NotificationsNoneOutlinedIcon sx={{ fontSize: 26, color: '#E6873C' }} />
            </Box>
          </Badge>
          <Typography sx={{ fontSize: 10, fontWeight: 700, color: PRIMARY, mt: 0.5, fontFamily: 'Open Sans' }}>{t('LEARNER_APP.ALERTS.TITLE')}</Typography>
        </Box>
      </Box>

      {/* My Learning / Dashboard */}
      <SwadhaarHomeTabs active="learning" tabs={homeTabs} />

      <Box sx={{ px: 2, pt: 2, flex: 1 }}>
        {/* Profile Card & Expandable Progress */}
        <Box sx={{ position: 'relative', mb: 3 }}>
          <Box sx={{ bgcolor: 'info.primary', borderRadius: '16px', p: 2, pb: viewMore ? 2 : 4 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2.5 }}>
              <Box>
                <Typography sx={{ fontFamily: "Open sans", color: '#FFFFFF', fontWeight: 700, fontSize: '24px' }}>
                  {t('LEARNER_APP.HOME.GREETING', { name: userName })}
                </Typography>
                <Typography sx={{ fontFamily: "Inter", color: '#FFFFFF', fontSize: 11, fontWeight: 400, mt: 0.5 }}>
                  {t('LEARNER_APP.PROFILE.FIELD_DESIGNATION')}: {designation}
                  {location ? ` - ${t(currentLocationLabelKey(designation))}: ${location}` : ''}
                </Typography>
              </Box>

              <Box
                sx={{
                  cursor: 'pointer',
                  transition: 'transform 0.2s',
                  '&:hover': { transform: 'scale(1.05)' }
                }}
                onClick={() => router.push('/swadhar-profile')}
              >
                <ProfileAvatar
                  initials={getInitials(userName)}
                  imageUrl={profileImageUrl || '/images/home_profile_default.png'}
                  size={52}
                  primaryColor={PRIMARY}
                />
              </Box>
            </Box>

            {/* Active Level */}
            {activeLevel && renderMobileLevelCard(activeLevel)}

            {/* Expanded Levels INSIDE same navy box */}
            <Collapse in={viewMore}>
              <Box sx={{ mt: 1 }}>
                {levels
                  .filter((l) => String(l.id) !== String(activeLevel?.id))
                  .map((l) => renderMobileLevelCard(l))}
              </Box>
            </Collapse>
          </Box>

          {/* View More Button (only when there are multiple levels) */}
          {levels.length > 1 && (
            <Box
              onClick={() => {
                telemetryFactory.interact({
                  eid: 'INTERACT',
                  edata: {
                    id: 'view-more-click',
                    type: 'CLICK',
                    pageid: 'home',
                    uid: localStorage.getItem('userId') || '',
                  },
                });
                setViewMore(!viewMore);
              }}
              sx={{
                position: 'absolute',
                bottom: -14,
                left: '50%',
                transform: 'translateX(-50%)',
                bgcolor: 'background.paper',
                border: (theme) => `0.5px solid #1C2B4A`,
                borderRadius: '4px',
                px: 1.5,
                py: 0.6,
                cursor: 'pointer',
                boxShadow: '0 2px 4px rgba(0,0,0,0.12)',
                zIndex: 5,
              }}
            >
              <Typography sx={{ fontSize: 11, color: 'info.primary', fontWeight: 500, fontFamily: "Inter, sans-serif" }}>
                {viewMore ? t('LEARNER_APP.HOME.VIEW_LESS') : t('LEARNER_APP.HOME.VIEW_MORE')}
              </Typography>
            </Box>
          )}
        </Box>

        {unreadCount > 0 && (
          <>
            <Typography sx={{ fontWeight: 700, fontFamily: 'Open sans', fontSize: '21px', mb: 2, color: '#1A1A1A' }}>{t('LEARNER_APP.HOME.ALERTS_TITLE')}</Typography>
            <Box sx={{ mb: 4 }}>
              <AlertsCarousel alerts={alerts} onAlertClick={handleAlertClick} />
            </Box>
          </>
        )}

        {learningNav}

        <Typography sx={{ fontWeight: 700, fontFamily: 'Open sans', fontSize: '21px', mb: 1.5, color: '#1A1A1A' }}>{t('LEARNER_APP.HOME.START_LEARNING')}</Typography>

        {/* ── SCREEN 5.3: Level Complete Celebration ── */}
        {/* {(() => {
          const completedLevelIdx = levels.findIndex((l, idx) =>
            l.completionPercentage >= 100 && levels[idx + 1] && levels[idx + 1].completionPercentage === 0
          );
          if (completedLevelIdx < 0) return null;
          const completedLevel = levels[completedLevelIdx];
          const nextLevel = levels[completedLevelIdx + 1];
          return (
            <Box sx={{ mb: 3 }}>
             
              <Box sx={{ bgcolor: '#fff', borderRadius: '20px', border: '1px solid #E5E7EB', p: 3, mb: 2.5, textAlign: 'center' }}>
                <Box sx={{
                  width: 96, height: 96, borderRadius: '50%', bgcolor: '#F59E0B',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  mx: 'auto', mb: 2, boxShadow: '0 6px 20px rgba(245,158,11,0.35)',
                }}>
                  <StarRoundedIcon sx={{ fontSize: 52, color: '#fff' }} />
                </Box>
                <Typography sx={{fontFamily: 'Inter, sans-serif', fontWeight: 800, fontSize: 14, color: '#F59E0B', mb: 0.5 }}>Congratulations!</Typography>
                <Typography sx={{fontFamily: 'Inter, sans-serif', fontSize: 12, fontWeight: 500, color: '#6B7280' }}>
                  You have finished {completedLevel.name}!
                </Typography>
              </Box>

              
              <Typography sx={{ fontWeight: 700, fontSize: 15, color: 'text.primary', mb: 1.5 }}>
                {nextLevel.name} Unlocked
              </Typography>
              <Box sx={{ border: '1.5px solid #E5E7EB', borderRadius: '16px', overflow: 'hidden', bgcolor: '#fff', mb: 2 }}>
                <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Box>
                    <Typography sx={{ fontWeight: 800, fontSize: 14, fontFamily: 'Inter, sans-serif', color: '#1C2B4A' }}>{nextLevel.name}</Typography>
                    <Typography sx={{ fontSize: 12, fontFamily: 'Inter, sans-serif', fontWeight: 500, color: '#9CA3AF', mt: 0.25 }}>
                      Completed 0/{nextLevel.totalModules} modules
                    </Typography>
                  </Box>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="#9CA3AF">
                    <path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/>
                  </svg>
                </Box>
                {(nextLevel.rawChildren || []).slice(0, 4).map((m: any, idx: number) => {
                  const mPerc = calculateNodeCompletion(m, statusData);
                  return (
                    <Box key={m.identifier} sx={{
                      px: 2, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.5,
                      borderBottom: idx < Math.min(3, (nextLevel.rawChildren || []).length - 1) ? '1px solid #F9FAFB' : 'none',
                    }}>
                      <Box sx={{ width: 32, display: 'flex', justifyContent: 'center' }}>
                        {mPerc >= 100 ? (
                          <CheckCircleRoundedIcon sx={{ color: SUCCESS, fontSize: 24 }} />
                        ) : (
                          <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <CircularProgress variant="determinate" value={100} size={24} thickness={4} sx={{ color: '#E5E7EB', position: 'absolute' }} />
                            <CircularProgress variant="determinate" value={mPerc} size={24} thickness={4} sx={{ color: mPerc > 0 ? PRIMARY : 'transparent' }} />
                            <Typography sx={{ position: 'absolute', fontSize: 7, fontWeight: 700, color: mPerc > 0 ? PRIMARY : '#9CA3AF' }}>{Math.round(mPerc)}%</Typography>
                          </Box>
                        )}
                      </Box>
                      <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#1F2937', flex: 1 }}>{m.name}</Typography>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="#D1D5DB">
                        <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/>
                      </svg>
                    </Box>
                  );
                })}
              </Box>

              <Box sx={{ display: 'flex', gap: 1.5 }}>
                <Button
                  variant="outlined"
                  sx={{ fontFamily: 'Inter, sans-serif',flex: 1, borderColor: PRIMARY, color: PRIMARY, borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.25 }}
                  onClick={() => router.push('/profile')}
                >
                  Download Certificate
                </Button>
                <Button
                  variant="contained"
                  sx={{ fontFamily: 'Inter, sans-serif', flex: 1, bgcolor: PRIMARY, color: '#fff', borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.25, '&:hover': { bgcolor: '#D1752D' } }}
                  onClick={() => {
                    trackCourseClick(nextLevel.id);
                    const firstModule = nextLevel.rawChildren?.[0];
                    if (firstModule) {
                      router.push(`/learn/${nextLevel.id}/${firstModule.identifier}`);
                    } else {
                      router.push(`/learn/${nextLevel.id}`);
                    }
                  }}
                >
                  Start Next Level
                </Button>
              </Box>
            </Box>
          );
        })()} */}

        {activeLevel && (
          <SwadhaarLevelAccordion
            levelId={activeLevel.id}
            levelName={activeLevel.name}
            levelDescription={activeLevel.description}
            completedModules={activeLevel.completedModules}
            totalModules={activeLevel.totalModules}
            completionPercentage={activeLevel.completionPercentage}
            isUnlocked={activeLevel.isUnlocked}
            isExpanded={expandedActive}
            selectedLanguage={selectedLanguage || undefined}
            onChangeLanguage={() => setLanguageModalOpen(true)}
            onToggle={() => setExpandedActive(!expandedActive)}
            statusData={statusData}
            onModuleClick={(mid, sId, lId) => {
              handleCourseCardClick(() => {
                trackCourseClick(mid);
                if (lId && sId) {
                  router.push(`/learn/${activeLevel.id}/${mid}/${sId}/${lId}`);
                } else if (sId) {
                  router.push(`/learn/${activeLevel.id}/${mid}/${sId}`);
                } else {
                  router.push(`/learn/${activeLevel.id}/${mid}`);
                }
              });
            }}
            modules={activeLevel.rawChildren}
          />
        )}
      </Box>

      <SwadhaarBottomNav />

      {/* ── Language Preference Modal ── */}
      <LanguagePreferenceModal
        open={languageModalOpen}
        onClose={() => {
          setLanguageModalOpen(false);
          pendingNavigationRef.current = null;
        }}
        onSelect={handleLanguageSelect}
        selectedLanguage={selectedLanguage}
      />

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
            <Typography sx={{ fontSize: '20', fontWeight: 700, fontStyle: "bold", color: '#1F2937', mb: 1, fontFamily: 'Open Sans', textAlign: 'left' }}>Update Name</Typography>
            <Typography sx={{ color: '#4B5563', mb: 4, fontSize: 14, fontFamily: 'Open Sans' }}>Please update your profile name on the edit profile page.</Typography>
            <Button fullWidth variant="outlined" onClick={() => { setShowUpdateProfilePrompt(false); router.push('/swadhar-profile'); }} sx={{ borderColor: PRIMARY, color: PRIMARY, borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.5, fontSize: 15, fontFamily: 'Inter, sans-serif', '&:hover': { borderColor: PRIMARY, bgcolor: 'rgba(230,135,60,0.04)' } }}>Go to Edit Profile</Button>
          </Box>
        </Box>
      </Modal>
    </Box>
  );
}
