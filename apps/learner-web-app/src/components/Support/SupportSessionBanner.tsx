'use client';

import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Button, Typography } from '@mui/material';
import { showToastMessage } from '@learner/components/ToastComponent/Toastify';
import {
  endCurrentSupportSession,
  getStoredSupportSession,
  leaveSupportSession,
  StoredSupportSession,
  SUPPORT_SESSION_ENDED,
  SUPPORT_SESSION_READ_ONLY,
} from '@learner/utils/API/SupportSessionService';

const BANNER_HEIGHT = 44;
const TICK_MS = 15_000;

const minutesLeft = (session: StoredSupportSession): number =>
  Math.max(0, Math.ceil((new Date(session.expiresAt).getTime() - Date.now()) / 60000));

/**
 * Shown on every screen while an admin is signed in as this user (a support session): who is viewed, the time left
 * and End session. It can't be closed. When the time is up, or the server says the session ended, everything is
 * cleared and the sign-in page opens. Refused changes (the session is read only) are explained once in a while.
 */
const SupportSessionBanner: React.FC = () => {
  const [session, setSession] = useState<StoredSupportSession | null>(null);
  const [minutes, setMinutes] = useState(0);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    setSession(getStoredSupportSession());
  }, []);

  // Room for the fixed banner
  useEffect(() => {
    if (!session) return;
    const previous = document.body.style.paddingTop;
    document.body.style.paddingTop = `${BANNER_HEIGHT}px`;
    return () => {
      document.body.style.paddingTop = previous;
    };
  }, [session]);

  // Countdown, and the end of the session
  useEffect(() => {
    if (!session) return;
    const tick = () => {
      const left = minutesLeft(session);
      setMinutes(left);
      if (left <= 0) leaveSupportSession();
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [session]);

  // The server's answers: ended / expired session, refused change
  useEffect(() => {
    if (!session) return;
    let lastNotice = 0;
    const id = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        const status = error?.response?.status;
        const text = JSON.stringify(error?.response?.data || '');
        if (status === 401 && text.includes(SUPPORT_SESSION_ENDED)) {
          leaveSupportSession();
        } else if (status === 403 && text.includes(SUPPORT_SESSION_READ_ONLY) && Date.now() - lastNotice > 5000) {
          lastNotice = Date.now();
          showToastMessage('This is a support session. Changes are not allowed.', 'error');
        }
        return Promise.reject(error);
      }
    );
    return () => axios.interceptors.response.eject(id);
  }, [session]);

  const handleEnd = useCallback(async () => {
    setEnding(true);
    try {
      await endCurrentSupportSession();
    } catch {
      /* the session still stops on its own; leave either way */
    }
    leaveSupportSession();
  }, []);

  if (!session) return null;

  return (
    <Box
      role="status"
      sx={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        height: BANNER_HEIGHT,
        zIndex: 2000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        px: 2,
        backgroundColor: '#B42318',
        color: '#FFFFFF',
      }}
    >
      <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2 }}>
        Support session: viewing as {session.userName || 'user'} · read only · {minutes} min left
      </Typography>
      <Button
        size="small"
        onClick={handleEnd}
        disabled={ending}
        sx={{ color: '#FFFFFF', border: '1px solid #FFFFFF', textTransform: 'none', fontSize: 12, flexShrink: 0 }}
      >
        End session
      </Button>
    </Box>
  );
};

export default SupportSessionBanner;
