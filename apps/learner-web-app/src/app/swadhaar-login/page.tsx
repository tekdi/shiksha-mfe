'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Box, Typography, TextField, Button, CircularProgress, useMediaQuery, useTheme, Modal } from '@mui/material';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { checkSwadhaarUserExists, sendSwadhaarOtp, verifySwadhaarOtp, loginSwadhaarLearner, getSwadhaarAuthUser, SWADHAAR_ACADEMIC_YEAR_ID } from '@learner/utils/API/SwadhaarAuthService';
import { showToastMessage } from '@learner/components/ToastComponent/Toastify';
import { profileComplitionCheck, getUserDetails, setLocalStorageFromCustomFields } from '@learner/utils/API/userService';
import { useTenant } from '@learner/context/TenantContext';
import { useTranslation } from '@shared-lib';
import { SwadhaarDesktopLogin } from '@learner/components/Swadhaar/Desktop';
import { getMyGroupRoles, landingPath, storeGroupRoleFlags } from '@learner/utils/swadhaarReviewer';
import { storeRoleDisplayName } from '@learner/utils/swadhaarRoles';

const SWADHAAR_TENANT_ID = '35529b5d-526f-4da5-bc6e-64f740023d26';
const PRIMARY = '#E6873C';
const DARK_NAV = '#1C2B4A';
const TIMER_SECS = 120;
const MAX_RESEND = 3;
const OTP_LEN = 6;

export default function SwadhaarLoginPage() {
  const router = useRouter();
  const { tenant } = useTenant();
  const { t } = useTranslation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));

  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState<string[]>(Array(OTP_LEN).fill(''));
  const [otpHash, setOtpHash] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [resendAttempts, setResendAttempts] = useState(0);
   const [otpSent, setOtpSent] = useState(false);
   const [isCheckingAuth, setIsCheckingAuth] = useState(true);
   const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Check if user is already logged in
  useEffect(() => {
    const token = localStorage.getItem('token');
    const userId = localStorage.getItem('userId');
    if (token && userId) {
      router.replace(landingPath());
    } else {
      setIsCheckingAuth(false);
    }
  }, [router]);

  // Clear timer on unmount
  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const startTimer = () => {
    setResendTimer(TIMER_SECS);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendTimer((prev) => {
        if (prev <= 1) { clearInterval(timerRef.current!); return 0; }
        return prev - 1;
      });
    }, 1000);
  };

  const handleSendOtp = useCallback(async () => {
    const trimmed = mobile.trim();
    if (trimmed.length < 10) {
      showToastMessage(t('FORM_ERROR_MESSAGES.ENTER_VALID_MOBILE_NUMBER'), 'error');
      return;
    }
    if (resendAttempts >= MAX_RESEND) {
      showToastMessage(t('LEARNER_APP.LOGIN.MAX_RESEND'), 'error');
      return;
    }

    setIsSendingOtp(true);
    try {
      const tenantId = localStorage.getItem('domainTenantId') || tenant?.tenantId || SWADHAAR_TENANT_ID;

      // Informational only: /user/v1/list does not find every registered learner by mobile (a just-created
      // learner returns 404), so a miss must not block sign-in. Unknown numbers fail at the learner login below.
      const exists = await checkSwadhaarUserExists(trimmed, tenantId);
      if (exists === false) console.warn('Swadhaar user list found no user for this mobile; continuing to OTP');

      // Send OTP
      const otpResp = await sendSwadhaarOtp(trimmed, 'signup', tenantId);
      const hash = otpResp?.result?.data?.hash || otpResp?.result?.hash || '';
      setOtpHash(hash);
      setOtpSent(true);
      setOtp(Array(OTP_LEN).fill(''));
      setResendAttempts((prev) => prev + 1);
      startTimer();
      showToastMessage(t('OTP_SENT_SUCCESSFULLY'), 'success'); // Key might vary, using fallback for now
    } catch (err: any) {
      console.error('Send OTP error:', err);
      const errorMsg = err?.response?.data?.params?.errmsg || t('LEARNER_APP.LOGIN.SEND_OTP_ERROR');
      showToastMessage(errorMsg, 'error');
    } finally {
      setIsSendingOtp(false);
    }
  }, [mobile, resendAttempts, tenant, t]);


  const handleSignIn = async () => {
    const otpStr = otp.join('');
    if (!otpStr || otpStr.length < 4) {
      showToastMessage(t('LEARNER_APP.LOGIN.OTP_PLACEHOLDER'), 'error');
      return;
    }
    setIsSigningIn(true);
    try {
      const trimmed = mobile.trim();
      const verifyResp = await verifySwadhaarOtp({ mobile: trimmed, otp: otpStr, hash: otpHash });
      let token = verifyResp?.result?.token || verifyResp?.result?.access_token;
      let refreshToken = verifyResp?.result?.refresh_token;

      // verify-otp only confirms the OTP ({ success: true }); the learner's token comes from auth/login
      if (!token && verifyResp?.result?.success === true) {
        try {
          const session = await loginSwadhaarLearner(trimmed);
          token = session?.access_token;
          refreshToken = session?.refresh_token;
        } catch (loginErr: any) {
          console.error('Learner login error:', loginErr);
          showToastMessage(loginErr?.response?.data?.params?.errmsg || t('LEARNER_APP.LOGIN.NOT_REGISTERED'), 'error');
          return;
        }
      }

      if (!token) {
        const errorMsg = verifyResp?.params?.errmsg || t('LEARNER_APP.LOGIN.INVALID_OTP');
        showToastMessage(errorMsg, 'error');
        return;
      }

      localStorage.setItem('token', token);
      if (refreshToken) localStorage.setItem('refreshToken', refreshToken);

      // Fetch user info
      const userResp = await getSwadhaarAuthUser(token);
      if (!userResp) { showToastMessage('Failed to load user info.', 'error'); return; }

      // Handle nested userData if present
      const userData = userResp?.userData || userResp;
console.log("USER data---",userData)
      // The Swadhaar learner app is for trainers
     // Roles with a view in the Swadhaar learner app: trainers get the learner
      // home, CFL and ARM get the CFL dashboard (see swadhaar-home redirect).
      // Matched on roleCode so renaming a role's label does not lock users out.
      const ALLOWED_ROLE_CODES = ['trainer', 'cfl', 'arm'];
      const roleCode = String(userData?.tenantData?.[0]?.roleCode || '').toLowerCase();
      // Group roles (Learner / Reviewer per group) decide the header tabs (My Learning / Dashboard).
      // A Reviewer in at least one group may sign in whatever their organisation role (Task 77).
      // null = could not ask; then only the role decides and the pages ask again.
      const groupRoles = await getMyGroupRoles(token, userData?.tenantData?.[0]?.tenantId);
      const isReviewer = (groupRoles?.reviewer.length ?? 0) > 0;
      storeGroupRoleFlags(groupRoles);
      if (roleCode && !ALLOWED_ROLE_CODES.includes(roleCode) && !isReviewer) {
        storeGroupRoleFlags(null);
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        showToastMessage('This account is not allowed to use the learner app.', 'error');
        return;
      }
       // Role labels are editable in the Roles table (e.g. cfl -> "District Incharge",
      // trainer -> "Trainer/CFL Incharge"), but many screens branch on `userRole`
      // ('CFL' / 'ARM' / 'Trainer'). Derive `userRole` from the stable roleCode so a
      // rename cannot change behaviour; keep the label for display only.
      const LEGACY_ROLE_BY_CODE: Record<string, string> = { cfl: 'CFL', arm: 'ARM', trainer: 'Trainer' };
      const roleTitle = userData?.tenantData?.[0]?.roleName || '';
      const userRole = LEGACY_ROLE_BY_CODE[roleCode] || roleTitle;
      const userId = userData?.userId;
      const tenantId = userData?.tenantData?.[0]?.tenantId;
      // Task 24: the header shows the role's display name ("District In-charge"), not its code
      await storeRoleDisplayName(roleCode, roleTitle, token, tenantId, userData?.tenantData?.[0]?.displayName);
      const tenantName = userData?.tenantData?.[0]?.tenantName;
      const createdAt = userData?.createdAt;

      localStorage.setItem('userId', userId);
      localStorage.setItem('token', token);
      localStorage.setItem('firstName', userData?.firstName || '');
      localStorage.setItem('lastName', userData?.lastName || '');
      localStorage.setItem('name', userData?.firstName || '');
      localStorage.setItem('userRole', userRole);
      localStorage.setItem('roleCode', roleCode);
      localStorage.setItem('tenantId', tenantId);
      localStorage.setItem('userProgram', tenantName);
      localStorage.setItem('mobileNumber', userData?.mobile || trimmed);
      if (createdAt) localStorage.setItem('createdAt', createdAt);
      
      // Fetch full profile to get the image URL (stored in 'name' field)
      try {
        const fullProfile = await getUserDetails(userId, true);
        const userProf = fullProfile?.result?.userData;
        const imageUrl = userProf?.name || userProf?.basicDetails?.image || '';
        if (imageUrl) localStorage.setItem('profilePicture', imageUrl);
        if (userProf?.customFields) setLocalStorageFromCustomFields(userProf.customFields);
      } catch (e) { console.error('Failed to fetch full profile for image', e); }

      const templateId = userData?.tenantData?.[0]?.templateId || 'cm7nbogii000moc3gth63l863';
      localStorage.setItem('templateId', templateId);
      localStorage.setItem('templtateId', templateId);
      
      const channelId = userData?.tenantData?.[0]?.channelId;
      const collectionFramework = userData?.tenantData?.[0]?.collectionFramework;
      if (channelId) localStorage.setItem('channelId', channelId);
      if (collectionFramework) localStorage.setItem('collectionFramework', collectionFramework);

      document.cookie = `token=${token}; path=/; secure; SameSite=Strict`;

      await profileComplitionCheck().catch(() => {});
       localStorage.setItem('academicYearId', SWADHAAR_ACADEMIC_YEAR_ID);

      // Opens on My Learning when the user has that tab, else on the Dashboard (roleCode is stored above)
      window.location.href = `${window.location.origin}${landingPath()}`;
    } catch (err: any) {
      console.error('Sign in error:', err);
      const errorMsg = err?.response?.data?.params?.errmsg || t('LEARNER_APP.LOGIN.INVALID_OTP');
      showToastMessage(errorMsg, 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const canSendOtp =
    mobile.trim().length === 10 && !isSendingOtp && resendTimer === 0 && resendAttempts < MAX_RESEND;
  const canSignIn = mobile.trim().length === 10 && otp.join('').length === OTP_LEN && !isSigningIn;

  const focusOtpInput = (index: number) => {
    if (index < 0 || index >= OTP_LEN) return;
    const el = document.getElementById(`swadhaar-otp-${index}`) as HTMLInputElement | null;
    el?.focus();
  };

  const setOtpDigit = (index: number, digitsToInsert: string) => {
    const clamped = digitsToInsert.replace(/\D/g, '').slice(0, OTP_LEN - index);
    if (!clamped) {
      setOtp((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return 0;
    }

    setOtp((prev) => {
      const next = [...prev];
      clamped.split('').forEach((d, i) => {
        next[index + i] = d;
      });
      return next;
    });

    return clamped.length;
  };

  const handleOtpChange = (index: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, '');

    if (!digits) {
      setOtp((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    const insertedCount = setOtpDigit(index, digits);
    const nextIndex = Math.min(index + insertedCount, OTP_LEN - 1);
    if (insertedCount > 0) focusOtpInput(nextIndex);
  };

  const handleOtpPaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text') || '';
    const digits = pasted.replace(/\D/g, '');
    if (!digits) return;

    const insertedCount = setOtpDigit(index, digits);
    const nextIndex = Math.min(index + insertedCount, OTP_LEN - 1);
    focusOtpInput(nextIndex);
  };

  if (isCheckingAuth) {
    return (
      <Box sx={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'background.default' }}>
        <CircularProgress sx={{ color: PRIMARY }} />
      </Box>
    );
  }

  // ── Desktop branch ────────────────────────────────────────
  if (isDesktop) {
    return (
      <>
        <SwadhaarDesktopLogin
          mobile={mobile}
          otp={otp}
          otpSent={otpSent}
          isSendingOtp={isSendingOtp}
          isSigningIn={isSigningIn}
          resendTimer={resendTimer}
          resendAttempts={resendAttempts}
          canSendOtp={canSendOtp}
          canSignIn={canSignIn}
          onMobileChange={(v) => setMobile(v)}
          onOtpChange={handleOtpChange}
          onOtpKeyDown={(idx, e) => { if (e.key === 'Backspace' && otp[idx] === '' && idx > 0) focusOtpInput(idx - 1); }}
          onOtpPaste={handleOtpPaste}
          onSendOtp={handleSendOtp}
          onSignIn={handleSignIn}
        />
      </>
    );
  }

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
           {/* Top-left: Sign In text */}
        <Typography
          sx={{
            position: 'absolute',
            top: 16,
            left: 20,
            fontWeight: 600,
            color: 'common.white',
          }}
        >
          {t('LEARNER_APP.LOGIN.SIGN_IN')}
        </Typography>
      {/* Header — dark navy (≈ 40% height) */}
      <Box
        sx={{
          bgcolor: 'info.primary',
          pt: 6,
          pb: 5,
          px: 3,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          position: 'relative',
        }}
      >
   

        {/* Logo */}
        <Box
              sx={{
                width: 120,
                height: 120,
                borderRadius: '20px',
                overflow: 'hidden',
                mb: 3,
                boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Image
                src="/images/swadhar_logo.png"
                alt={t('LEARNER_APP.HOME.LOGO_ALT')}
                width={120}
                height={120}
                style={{ objectFit: 'contain' }}
              />
            </Box>

        <Typography sx={{fontFamily:'Open Sans',fontSize:26, fontWeight: 700, color: 'common.white', mb: 0.5 }}>
          {t('LEARNER_APP.LOGIN.WELCOME')}
        </Typography>
        <Typography  sx={{fontFamily:'Open Sans',fontSize:14,fontWeight:400, color: '#FFFFFF8C' }}>
          {t('LEARNER_APP.LOGIN.SUBTITLE')}
        </Typography>
      </Box>

      {/* White card — rounded top corners */}
      <Box
        sx={{
          flex: 1,
          bgcolor: 'background.paper',
          borderRadius: '24px 24px 0 0',
          mt: '-16px',
          px: 3,
          pt: 3,
          pb: 4,
        }}
      >
        {/* Mobile Number */}
        <Typography  sx={{fontFamily:"Open Sans",fontSize: 13, fontWeight: 600, color: '#1A1A1A', mb: 0.75 }}>
          {t('LEARNER_APP.LOGIN.MOBILE_LABEL')}
        </Typography>
        <TextField
          fullWidth
          placeholder={t('LEARNER_APP.LOGIN.MOBILE_PLACEHOLDER')}
          value={mobile}
          onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
          inputProps={{ inputMode: 'numeric', maxLength: 10 }}
          sx={{
            mb: 2.5,
            '& .MuiOutlinedInput-root': {
              borderRadius: '8px',
              '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: PRIMARY },
            },
            '& .MuiInputBase-input': {
              fontSize: 14,
              fontFamily: 'Open Sans',
              fontWeight: 400,
              color: '#1A1A1A',
            },
            '& .MuiOutlinedInput-notchedOutline': { borderColor: '#999999ff' },
          }}
        />

        {/* OTP */}
        <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#1A1A1A', mb: 0.75, fontFamily: 'Open Sans' }}>
          {t('LEARNER_APP.LOGIN.OTP_LABEL')}
        </Typography>
        <Box sx={{ display: 'flex', justifyContent: 'flex-start', gap: { xs: 1.5, sm: 2 }, mb: 2.75 }}>
          {otp.map((digit, idx) => (
            <TextField
              key={idx}
              id={`swadhaar-otp-${idx}`}
              value={digit}
              disabled={!otpSent}
              onChange={(e) => handleOtpChange(idx, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && otp[idx] === '' && idx > 0) focusOtpInput(idx - 1);
              }}
              inputProps={{
                maxLength: 1,
                inputMode: 'numeric',
                style: { textAlign: 'center' },
                onPaste: (e: any) => handleOtpPaste(idx, e),
              }}
              sx={{
                flex: 1,
                minWidth: 0,
                maxWidth: 58,
                '& .MuiOutlinedInput-root': {
                  borderRadius: '8px',
                  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: PRIMARY },
                },
                '& .MuiInputBase-input': {
                  fontSize: { xs: 14, sm: 16 },
                  fontFamily: 'Open Sans',
                  fontWeight: 400,
                  color: '#1A1A1A',
                  p: { xs: '12px 4px', sm: '16.5px 14px' }, // Decrease padding to avoid text overflow on small widths
                },
                '& .MuiOutlinedInput-notchedOutline': { borderColor: '#999999ff' },
              }}
            />
          ))}
        </Box>

        

        {/* Sign In button */}
        <Button
          fullWidth
          onClick={handleSignIn}
          disabled={!canSignIn}
          sx={{
            py: 1.75,
            bgcolor: canSignIn ? PRIMARY : '#E5E7EB',
            color: canSignIn ? '#fff' : '#9CA3AF',
            borderRadius: '10px',
            fontWeight: 600,
            fontSize: 15,
            textTransform: 'none',
            fontFamily: 'Open Sans',
            boxShadow: canSignIn ? `0 4px 14px rgba(230,135,60,0.35)` : 'none',
            '&:hover': { bgcolor: canSignIn ? '#d4782e' : '#E5E7EB' },
            '&:disabled': { color: '#9CA3AF', bgcolor: '#E5E7EB' },
          }}
        >
          {isSigningIn ? <CircularProgress size={20} sx={{ color: '#fff' }} /> : t('LEARNER_APP.LOGIN.SIGN_IN')}
        </Button>
        {/* Send/Resend OTP — right aligned */}
        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 3,mt:2 }}>
          <Box
            component="span"
            onClick={canSendOtp ? handleSendOtp : undefined}
            sx={{
              fontSize: 13,
              color: canSendOtp ? '#E6873C' : '#9CA3AF',
              fontWeight: 600,
              cursor: canSendOtp ? 'pointer' : 'not-allowed',
              fontFamily: 'Open Sans',
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
            }}
          >
            {isSendingOtp ? (
              <CircularProgress size={14} sx={{ color: PRIMARY }} />
            ) : resendTimer > 0 ? (
              t('LEARNER_APP.LOGIN.RESEND_IN', { seconds: `${Math.floor(resendTimer / 60)}:${String(resendTimer % 60).padStart(2, '0')}` })
            ) : otpSent ? (
              t('LEARNER_APP.LOGIN.SEND_RESEND_OTP') // Logic shows Resend OTP
            ) : (
              t('LEARNER_APP.LOGIN.SEND_RESEND_OTP')
            )}
          </Box>
        </Box>
      </Box>

    </Box>
  );
}