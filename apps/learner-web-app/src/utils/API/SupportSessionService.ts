import axios from 'axios';
import { SWADHAAR_BASE_URL, SWADHAAR_CHANNEL_ID, SWADHAAR_TENANT_ID } from '@learner/utils/API/SwadhaarAuthService';

/**
 * Support sign-in ("login as user"): an admin signs in as this user from the admin portal for a short, read-only,
 * logged session. The admin portal opens /support-signin?code=...; the one-time code is traded here for the session.
 * User service src/support, middleware support-session.service.
 */
export const SUPPORT_SESSION_KEY = 'supportSession';

/** Message codes the middleware answers with */
export const SUPPORT_SESSION_ENDED = 'SUPPORT_SESSION_ENDED';
export const SUPPORT_SESSION_READ_ONLY = 'SUPPORT_SESSION_READ_ONLY';

export interface StoredSupportSession {
  sessionId: string;
  /** ISO time the session stops */
  expiresAt: string;
  /** The user being viewed, for the banner */
  userName: string;
}

export interface RedeemedSupportSession {
  accessToken: string;
  sessionId: string;
  targetUserId: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export const getStoredSupportSession = (): StoredSupportSession | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SUPPORT_SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.sessionId && parsed?.expiresAt ? parsed : null;
  } catch {
    return null;
  }
};

export const isSupportSession = (): boolean => getStoredSupportSession() !== null;

/** POST /user/v1/support/sessions/redeem: a public route, the one-time code is the credential */
export const redeemSupportCode = async (code: string): Promise<RedeemedSupportSession> => {
  const response = await axios.post(
    `${SWADHAAR_BASE_URL}/user/v1/support/sessions/redeem`,
    { code },
    { headers: { tenantid: SWADHAAR_TENANT_ID, 'Content-Type': 'application/json' } }
  );
  return response?.data?.result;
};

/** POST /user/v1/support/sessions/end-current: the support session ends itself */
export const endCurrentSupportSession = async (): Promise<void> => {
  const token = localStorage.getItem('token');
  if (!token) return;
  await axios.post(
    `${SWADHAAR_BASE_URL}/user/v1/support/sessions/end-current`,
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
        tenantid: localStorage.getItem('tenantId') || SWADHAAR_TENANT_ID,
        'X-Channel-Id': SWADHAAR_CHANNEL_ID,
        'Content-Type': 'application/json',
      },
    }
  );
};

/** Removes everything the session stored and returns to the sign-in page */
export const leaveSupportSession = (): void => {
  try {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie.split(';').forEach((c) => {
      document.cookie = c.replace(/^ +/, '').replace(/=.*/, '=;expires=' + new Date().toUTCString() + ';path=/');
    });
  } finally {
    window.location.href = '/swadhaar-login';
  }
};
