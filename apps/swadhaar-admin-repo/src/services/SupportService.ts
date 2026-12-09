import { API_ENDPOINTS } from '@/utils/API/APIEndpoints';
import { get, post } from './RestClient';

/**
 * Support sign-in ("login as user"): an admin signs in as another user for a short, logged, read-only session.
 * User service src/support. Statuses: pending (code not used yet), open, ended, expired.
 */
export type SupportStatus = 'pending' | 'open' | 'ended' | 'expired';

export interface SupportSession {
  sessionId: string;
  status: SupportStatus;
  reason: string;
  ticketRef: string;
  adminUserId: string;
  adminName: string | null;
  targetUserId: string;
  targetName: string | null;
  targetUsername: string | null;
  createdAt: string;
  redeemedAt: string | null;
  expiresAt: string | null;
  endedAt: string | null;
  writesBlocked: number;
  requests: number;
}

export interface SupportAction {
  at: string;
  method: string;
  path: string;
  blocked: boolean;
}

export interface SupportListQuery {
  status?: SupportStatus | 'all';
  page: number;
  rowsPerPage: number;
}

const result = <T>(response: { data: { result: T } }): T => response.data.result;

/** Learner app address for the handoff link (set NEXT_PUBLIC_LEARNER_APP_URL in the admin build) */
export const learnerAppUrl = (): string => (process.env.NEXT_PUBLIC_LEARNER_APP_URL || '').replace(/\/+$/, '');

/** The learner app page that trades the one-time code for the session. The code is the only secret in it. */
export const supportSignInLink = (code: string): string =>
  `${learnerAppUrl()}/support-signin?code=${encodeURIComponent(code)}`;

export const startSupportSession = async (
  userId: string,
  reason: string,
  ticketRef: string
): Promise<{ sessionId: string; code: string; codeExpiresInSeconds: number }> =>
  result(await post(API_ENDPOINTS.supportSessionStart, { userId, reason: reason.trim(), ticketRef: ticketRef.trim() }));

export const listSupportSessions = async (
  query: SupportListQuery
): Promise<{ totalCount: number; items: SupportSession[] }> =>
  result(
    await post(API_ENDPOINTS.supportSessionList, {
      limit: query.rowsPerPage,
      offset: query.page * query.rowsPerPage,
      ...(query.status && query.status !== 'all' ? { status: query.status } : {}),
    })
  );

export const endSupportSession = async (sessionId: string): Promise<void> => {
  await post(API_ENDPOINTS.supportSessionEnd(sessionId), {});
};

export const getSupportSessionActions = async (sessionId: string): Promise<SupportAction[]> =>
  result(await get(API_ENDPOINTS.supportSessionActions(sessionId)));
