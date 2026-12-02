'use client';

import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Box, Typography, LinearProgress, useMediaQuery, useTheme } from '@mui/material';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { VIDEO_DONE_PERCENT } from '@learner/utils/swadhaarProgression';

const PRIMARY = '#E6873C';
/**
 * Largest step between two position readings that still counts as playback (seconds). Readings come every
 * ~0.25 s (file video timeupdate) or ~1 s (YouTube); anything larger is a seek and earns no watch time.
 */
const MAX_PLAYBACK_STEP_SECONDS = 3;

interface VideoBlobProps {
  name: string;
  contentUrl: string;
  mimeType?: string;
  posterImage?: string;
  initialProgress?: number;
  isCompleted?: boolean;
  onProgress?: (percentage: number) => void;
  onComplete: () => void;
  onLoadError?: () => void;
}

/**
 * Plays a file or YouTube video. The video is done once VIDEO_DONE_PERCENT (70%) of it has been watched by
 * real playback: watch time is counted per second of the video actually played, so forward seeks (skipping
 * ahead, dragging to the end) add nothing and can never complete it; re-watching a part does not count twice.
 */
export const VideoBlob: React.FC<VideoBlobProps> = ({
  name,
  contentUrl,
  mimeType,
  posterImage,
  initialProgress,
  isCompleted,
  onProgress,
  onComplete,
  onLoadError
}) => {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const isYoutube = (mimeType || '').toLowerCase() === 'video/x-youtube' ||
                    contentUrl.includes('youtube.com') ||
                    contentUrl.includes('youtu.be');

  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const [progress, setProgress] = useState(initialProgress || 0);
  const [completed, setCompleted] = useState(isCompleted || false);
  const completionTriggeredRef = useRef(isCompleted || false);
  const lastReportedProgressRef = useRef(initialProgress || 0);
  const durationRef = useRef<number>(0);
  // Seconds of the video watched by playback (one entry per whole second)
  const watchedSecondsRef = useRef<Set<number>>(new Set());
  const seededRef = useRef(false);
  // Last position read while playing; null after a seek so the jump earns nothing
  const lastPositionRef = useRef<number | null>(null);
  const seekingRef = useRef(false);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (isCompleted) {
      setCompleted(true);
      completionTriggeredRef.current = true;
      setProgress(100);
      lastReportedProgressRef.current = 100;
    }
  }, [isCompleted]);

  const totalSeconds = () => Math.max(1, Math.ceil(durationRef.current));

  /** Saved progress from an earlier session counts as the start of the video already watched. */
  const seedSavedProgress = useCallback((saved?: number) => {
    if (seededRef.current || !durationRef.current) return;
    seededRef.current = true;
    const pct = Math.min(100, Math.max(0, saved || 0));
    const upTo = Math.floor((pct / 100) * totalSeconds());
    for (let s = 0; s < upTo; s++) watchedSecondsRef.current.add(s);
  }, []);

  useEffect(() => {
    if (initialProgress !== undefined && initialProgress > 0) {
      setProgress((prev) => Math.max(prev, initialProgress));
      lastReportedProgressRef.current = Math.max(lastReportedProgressRef.current, initialProgress);
      if (durationRef.current) seedSavedProgress(initialProgress);
    }
  }, [initialProgress, seedSavedProgress]);

  const setDuration = (duration: number) => {
    if (!duration || !isFinite(duration) || duration <= 0 || durationRef.current) return;
    durationRef.current = duration;
    seedSavedProgress(initialProgress);
  };

  const complete = () => {
    if (completionTriggeredRef.current) return;
    completionTriggeredRef.current = true;
    setCompleted(true);
    setProgress(100);
    onProgressRef.current?.(100);
    onCompleteRef.current();
  };

  /** One position reading while the video plays: credits the seconds played since the last reading. */
  const recordPosition = (currentTime: number) => {
    if (completionTriggeredRef.current || !durationRef.current) return;
    const previous = lastPositionRef.current;
    lastPositionRef.current = currentTime;
    if (previous === null) return;
    const step = currentTime - previous;
    // Backward seek, pause or a jump ahead: no watch time
    if (step <= 0 || step > MAX_PLAYBACK_STEP_SECONDS) return;
    for (let s = Math.floor(previous); s < Math.floor(currentTime); s++) watchedSecondsRef.current.add(s);

    const percent = Math.min(100, (watchedSecondsRef.current.size / totalSeconds()) * 100);
    setProgress((prev) => Math.max(prev, percent));
    if (percent >= lastReportedProgressRef.current + 2) {
      lastReportedProgressRef.current = percent;
      // Below the done mark only: the done mark itself is reported by complete()
      if (percent < VIDEO_DONE_PERCENT) onProgressRef.current?.(Math.round(percent));
    }
    if (percent >= VIDEO_DONE_PERCENT) complete();
  };

  const getYoutubeEmbedUrl = (url: string): string => {
    try {
      const parsed = new URL(url);
      if (parsed.hostname.includes('youtu.be'))
        return `https://www.youtube.com/embed/${parsed.pathname.replace('/', '')}`;
      if (parsed.hostname.includes('youtube.com')) {
        if (parsed.pathname.startsWith('/embed/')) return url;
        const id = parsed.searchParams.get('v');
        return id ? `https://www.youtube.com/embed/${id}` : '';
      }
    } catch {
      // ignore invalid URLs
    }
    const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
    if (match?.[1]) return `https://www.youtube.com/embed/${match[1]}`;
    return '';
  };

  const handlePlay = () => {
    if (!contentUrl) { setError(true); return; }
    setPlaying(true);
    if (!isYoutube) {
      videoRef.current?.play().catch(() => { setError(true); setPlaying(false); });
    }
  };

  /* ── File video: position readings from timeupdate; seeks reset the reading ── */
  const handleLoadedMetadata = () => {
    if (videoRef.current) setDuration(videoRef.current.duration);
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || seekingRef.current || video.paused) return;
    if (!durationRef.current) setDuration(video.duration);
    recordPosition(video.currentTime);
  };

  const handleSeeking = () => {
    seekingRef.current = true;
    lastPositionRef.current = null;
  };

  const handleSeeked = () => {
    seekingRef.current = false;
    // Playback continues from the new position; the jump itself is not watch time
    lastPositionRef.current = videoRef.current ? videoRef.current.currentTime : null;
  };

  const handleVideoEnded = () => {
    // Reaching the end completes only if enough was really watched (a seek to the end does not)
    const percent = (watchedSecondsRef.current.size / totalSeconds()) * 100;
    if (percent >= VIDEO_DONE_PERCENT) complete();
    lastPositionRef.current = null;
  };

  /* ── YouTube: position readings from the iframe API's infoDelivery messages ── */
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!isYoutube || !playing || completed || completionTriggeredRef.current) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (completionTriggeredRef.current) return;
        if (data?.event === 'onStateChange') {
          // 1 = playing; anything else (paused, buffering, ended, cued) breaks the playback run
          if (data?.info !== 1) lastPositionRef.current = null;
          if (data?.info === 0) handleVideoEnded();
        }
        if (data?.event === 'infoDelivery' && data?.info) {
          const { currentTime, duration, playerState } = data.info;
          if (duration !== undefined && duration > 0) setDuration(duration);
          if (playerState !== undefined && playerState !== 1) {
            lastPositionRef.current = null;
            return;
          }
          if (currentTime !== undefined) recordPosition(currentTime);
        }
      } catch {
        // not a YouTube message
      }
    };

    window.addEventListener('message', handleMessage);

    // Ask the player for state updates
    const interval = setInterval(() => {
      if (iframeRef.current?.contentWindow && !completionTriggeredRef.current) {
        iframeRef.current.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*');
      }
    }, 1000);

    return () => {
      window.removeEventListener('message', handleMessage);
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isYoutube, playing, completed]);

  const youtubeEmbedUrl = getYoutubeEmbedUrl(contentUrl);

  if (error) {
    return (
      <Box sx={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid #E5E7EB', bgcolor: '#fff', mb: 2 }}>
        <Box sx={{ bgcolor: '#1C2B4A', px: 2, py: 1 }}>
          <Typography sx={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: 700 }}>Video</Typography>
        </Box>
        <Box sx={{ bgcolor: '#0B1426', minHeight: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', px: 3 }}>
          <Typography sx={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, textAlign: 'center' }}>
            Video could not be loaded. Please try again later.
          </Typography>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ borderRadius: '12px', overflow: 'hidden', border: isDesktop ? 'none' : '1px solid #E5E7EB', bgcolor: isDesktop ? 'transparent' : '#fff', mb: isDesktop ? 0 : 2 }}>
      {!isDesktop && (
        <Box sx={{ bgcolor: '#1C2B4A', px: 2, py: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Typography sx={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: 700 }}>Video Lesson</Typography>
          {(completed || isCompleted) && <CheckCircleRoundedIcon sx={{ color: '#4CAF50', fontSize: 20 }} />}
        </Box>
      )}
      
      <Box sx={{ bgcolor: '#0B1426', position: 'relative', minHeight: 200 }}>
        {isYoutube ? (
          playing ? (
            <iframe 
              ref={iframeRef}
              src={`${youtubeEmbedUrl}?autoplay=1&rel=0&enablejsapi=1&origin=${typeof window !== 'undefined' ? window.location.origin : ''}`} 
              title={name} 
              style={{ width: '100%', aspectRatio: '16 / 9', border: 'none' }} 
              allow="autoplay; encrypted-media" 
              allowFullScreen 
            />
          ) : (
            <Box 
              onClick={handlePlay} 
              sx={{ 
                width: '100%', aspectRatio: '16 / 9', 
                backgroundImage: posterImage ? `url(${posterImage})` : 'none', 
                backgroundSize: 'cover', 
                cursor: 'pointer',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Box sx={{ 
                width: 56, height: 56, borderRadius: '50%', bgcolor: PRIMARY, 
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: '0 4px 16px rgba(230,135,60,0.4)'
              }}>
                <PlayArrowRoundedIcon sx={{ color: '#fff', fontSize: 32 }} />
              </Box>
            </Box>
          )
        ) : (
          <video 
            ref={videoRef} 
            src={contentUrl} 
            poster={posterImage} 
            style={{ width: '100%', maxHeight: 320, objectFit: 'contain' }} 
            controls={playing} 
            onEnded={handleVideoEnded} 
            onTimeUpdate={handleTimeUpdate}
            onSeeking={handleSeeking}
            onSeeked={handleSeeked}
            onLoadedMetadata={handleLoadedMetadata}
            onPlay={() => setPlaying(true)} 
            onError={() => { setError(true); onLoadError?.(); }} 
            preload="metadata" 
          />
        )}
        
        {!playing && !isYoutube && (
          <Box 
            onClick={handlePlay} 
            sx={{ 
              position: 'absolute', inset: 0, display: 'flex', 
              alignItems: 'center', justifyContent: 'center', 
              cursor: 'pointer', bgcolor: 'rgba(0,0,0,0.3)'
            }}
          >
            <Box sx={{ 
              width: 56, height: 56, borderRadius: '50%', bgcolor: PRIMARY, 
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 4px 16px rgba(230,135,60,0.4)'
            }}>
              <PlayArrowRoundedIcon sx={{ color: '#fff', fontSize: 32 }} />
            </Box>
          </Box>
        )}
      </Box>
      
      {progress > 0 && progress < 100 && !isCompleted && !completed && (
        <Box sx={{ px: 2, py: 1 }}>
          <LinearProgress 
            variant="determinate" 
            value={progress} 
            sx={{ height: 4, borderRadius: 2, '& .MuiLinearProgress-bar': { bgcolor: PRIMARY } }}
          />
          <Typography sx={{ fontSize: 11, color: '#6B7280', mt: 0.5, textAlign: 'center' }}>
            {Math.round(progress)}% watched · watch {VIDEO_DONE_PERCENT}% to complete
          </Typography>
        </Box>
      )}
    </Box>
  );
};
