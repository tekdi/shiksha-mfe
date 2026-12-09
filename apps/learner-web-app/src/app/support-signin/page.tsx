'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';
import {
  getSwadhaarAuthUser,
  SWADHAAR_ACADEMIC_YEAR_ID,
} from '@learner/utils/API/SwadhaarAuthService';
import { redeemSupportCode, SUPPORT_SESSION_KEY } from '@learner/utils/API/SupportSessionService';
import { getMyGroupRoles, landingPath, storeGroupRoleFlags } from '@learner/utils/swadhaarReviewer';
import { storeRoleDisplayName } from '@learner/utils/swadhaarRoles';

const LEGACY_ROLE_BY_CODE: Record<string, string> = { cfl: 'CFL', arm: 'ARM', trainer: 'Trainer' };

/**
 * Support sign-in: the admin portal opens /support-signin?code=<one-time code>. The code is taken out of the address bar
 * at once, traded for an access token (no refresh token) and the user's details are stored the way a normal sign-in
 * does, plus the support session (shown by the banner). A session already open on this browser is replaced.
 */
export default function SupportSignInPage() {
  const started = useRef(false);
  const [message, setMessage] = useState('Opening the support session...');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.search).get('code') || '';
    // The code is a credential: never leave it in the address bar or the history
    window.history.replaceState(null, '', window.location.pathname);

    const fail = (text: string) => {
      setFailed(true);
      setMessage(text);
    };
    if (!code) return fail('This support link is not valid. Start the session again from the admin portal.');

    (async () => {
      let session;
      try {
        session = await redeemSupportCode(code);
      } catch {
        return fail('This support link has expired or was already used. Start the session again from the admin portal.');
      }
      try {
        // Replace any session on this browser (the user's own or an earlier support session)
        localStorage.clear();
        sessionStorage.clear();
        const token = session.accessToken;
        localStorage.setItem('token', token);

        const userResp = await getSwadhaarAuthUser(token);
        const userData = userResp?.userData || userResp;
        const tenant = userData?.tenantData?.[0];
        const roleCode = String(tenant?.roleCode || '').toLowerCase();
        const roleTitle = tenant?.roleName || '';
        const userId = userData?.userId;
        const tenantId = tenant?.tenantId;

        storeGroupRoleFlags(await getMyGroupRoles(token, tenantId));
        await storeRoleDisplayName(roleCode, roleTitle, token, tenantId, tenant?.displayName);

        localStorage.setItem('userId', userId);
        localStorage.setItem('token', token);
        localStorage.setItem('firstName', userData?.firstName || '');
        localStorage.setItem('lastName', userData?.lastName || '');
        localStorage.setItem('name', userData?.firstName || '');
        localStorage.setItem('userRole', LEGACY_ROLE_BY_CODE[roleCode] || roleTitle);
        localStorage.setItem('roleCode', roleCode);
        localStorage.setItem('tenantId', tenantId);
        localStorage.setItem('userProgram', tenant?.tenantName || '');
        localStorage.setItem('mobileNumber', userData?.mobile || '');
        localStorage.setItem('templateId', tenant?.templateId || 'cm7nbogii000moc3gth63l863');
        localStorage.setItem('academicYearId', SWADHAAR_ACADEMIC_YEAR_ID);
        if (tenant?.channelId) localStorage.setItem('channelId', tenant.channelId);
        if (tenant?.collectionFramework) localStorage.setItem('collectionFramework', tenant.collectionFramework);
        document.cookie = `token=${token}; path=/; secure; SameSite=Strict`;

        const name = [userData?.firstName, userData?.lastName].filter(Boolean).join(' ') || userData?.username || '';
        localStorage.setItem(
          SUPPORT_SESSION_KEY,
          JSON.stringify({ sessionId: session.sessionId, expiresAt: session.expiresAt, userName: name })
        );
        window.location.href = `${window.location.origin}${landingPath()}`;
      } catch {
        localStorage.clear();
        fail('The support session could not be opened. Try again from the admin portal.');
      }
    })();
  }, []);

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, p: 3, textAlign: 'center' }}>
      {!failed && <CircularProgress />}
      <Typography sx={{ maxWidth: 420 }}>{message}</Typography>
    </Box>
  );
}
