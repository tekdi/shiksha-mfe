'use client';

import React, { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { fetchSwadhaarAttempt, fetchSwadhaarLesson } from '@learner/utils/API/SwadhaarService';
import { SWADHAAR_BASE_URL } from '@learner/utils/API/SwadhaarAuthService';
import { VideoBlob } from './VideoBlob';
import { ImageBlob } from './ImageBlob';
import { TextCardBlob } from './TextCardBlob';
import { LmsTestBlob } from './LmsTestBlob';
import { TextLessonBlob } from './TextLessonBlob';
import { LmsImageBlob } from './LmsImageBlob';
import { PdfScrollViewer } from './PdfScrollViewer';
import { blockKindOf } from '@learner/utils/swadhaarProgression';

const PRIMARY = '#E6873C';
const YOUTUBE_ID_REGEX = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/))([\w-]{11})/;
const VIDEO_EXTENSION_REGEX = /\.(mp4|webm|ogg|m3u8)(\?|$)/i;
const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|gif|svg|webp)(\?|$)/i;

export interface LmsLessonBlobProps {
  lessonId: string;
  courseId?: string;
  moduleId?: string;
  attemptId?: string;
  name: string;
  /** The lesson is already done by the app's rules (saved progress), e.g. a PDF read to the end earlier */
  completed?: boolean;
  onProgress?: (percentage: number) => void;
  onComplete: () => void;
  /** The lesson could not be loaded */
  onUnavailable?: () => void;
}

/**
 * The file / link URL of an LMS lesson. Uploaded files are stored as a server path the LMS serves under
 * /lms-service (/uploads/...); a root-relative /lms-service/... path only needs the middleware base URL.
 */
const resolveMediaUrl = (raw?: string): string => {
  const value = (raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value) || value.startsWith('//')) return value;
  const path = value.replace(/^\/+/, '');
  if (path.startsWith('lms-service/')) return `${SWADHAAR_BASE_URL}/${path}`;
  if (path.startsWith('uploads/')) return `${SWADHAAR_BASE_URL}/lms-service/${path}`;
  return value;
};

const youtubeEmbedUrl = (url: string): string | null => {
  const id = url.match(YOUTUBE_ID_REGEX)?.[1];
  return id ? `https://www.youtube.com/embed/${id}?rel=0` : null;
};

const Frame: React.FC<{ title: string; src: string; height?: number | string; onLoad?: () => void }> = ({ title, src, height = 420, onLoad }) => (
  <Box sx={{ width: '100%', height, bgcolor: '#000' }}>
    <iframe
      title={title}
      src={src}
      onLoad={onLoad}
      style={{ width: '100%', height: '100%', border: 0 }}
      allow="autoplay; encrypted-media; fullscreen"
      allowFullScreen
    />
  </Box>
);

const NoticeCard: React.FC<{ message: string; actionLabel?: string; href?: string; onAction?: () => void }> = ({
  message,
  actionLabel,
  href,
  onAction,
}) => (
  <Box sx={{ p: 3, textAlign: 'center', bgcolor: '#fff' }}>
    <Typography sx={{ fontSize: 14, color: '#4B5563', mb: href ? 2 : 0 }}>{message}</Typography>
    {href && (
      <Button
        variant="contained"
        href={href}
        onClick={onAction}
        target="_blank"
        rel="noopener noreferrer"
        sx={{ bgcolor: PRIMARY, textTransform: 'none', fontWeight: 700, boxShadow: 'none' }}
      >
        {actionLabel}
      </Button>
    )}
  </Box>
);

/**
 * Plays an LMS lesson. The lesson (GET lms-service/v1/lessons/:id) names its block type by format/subFormat:
 * YouTube or file video, PDF document, text blocks (intro, hook, concept, analysis, objectives, summary, FAQ,
 * text), image, assessment (test, anywhere in the course) and links.
 */
export const LmsLessonBlob: React.FC<LmsLessonBlobProps> = ({ lessonId, courseId, moduleId, attemptId, name, completed: completedByApp = false, onProgress, onComplete, onUnavailable }) => {
  const [lesson, setLesson] = useState<any>(null);
  const [attempt, setAttempt] = useState<any>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLesson(null);
    setError(false);
    fetchSwadhaarLesson(lessonId)
      .then((result) => !cancelled && setLesson(result))
      .catch(() => {
        if (cancelled) return;
        setError(true);
        onUnavailable?.();
      });
    if (attemptId) {
      fetchSwadhaarAttempt(attemptId)
        .then((result) => !cancelled && setAttempt(result))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [lessonId, attemptId]);

  if (error) return <NoticeCard message="This lesson could not be loaded." />;
  if (!lesson) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 160 }}>
        <CircularProgress size={32} sx={{ color: PRIMARY }} />
      </Box>
    );
  }

  const url: string = resolveMediaUrl(lesson.media?.path || lesson.media?.source || lesson.mediaContentSource);
  const format: string = lesson.format;
  const subFormat: string = lesson.subFormat || '';
  const kind = blockKindOf(format, subFormat);
  // Completed lessons are saved with status 'completed'; the percentage alone may be missing
  const attemptStatus = String(attempt?.status ?? '').toLowerCase();
  const initialProgress = attemptStatus === 'completed' ? 100 : attempt?.completionPercentage ?? 0;
  // Saved progress of 70% or more counts as done (existing progress keeps working)
  const alreadyDone = completedByApp || initialProgress >= 70;
  const embed = youtubeEmbedUrl(url);

  // Assessment: shown inline wherever the admin placed it; only a pass completes it
  if (format === 'test') {
    const testId: string = (lesson.media?.source || lesson.mediaContentSource || lesson.media?.path || '').trim();
    if (!testId) return <NoticeCard message="This assessment has no test attached." />;
    return <LmsTestBlob testId={testId} lessonId={lessonId} courseId={courseId} moduleId={moduleId} onComplete={onComplete} />;
  }

  if (format === 'video') {
    // YouTube videos also go through VideoBlob: it listens to the player so progress and completion are reported
    return (
      <VideoBlob
        name={name}
        contentUrl={url}
        initialProgress={initialProgress}
        isCompleted={alreadyDone}
        onProgress={onProgress}
        onComplete={onComplete}
      />
    );
  }

  // PDF: done only when scrolled to the end (drawn in the page with pdf.js)
  if (format === 'document' || subFormat === 'pdf') {
    if (!url) return <NoticeCard message="This document has no file attached." />;
    return <PdfScrollViewer key={url} name={name} url={url} completed={alreadyDone} onComplete={onComplete} />;
  }

  // Image block: URL in mediaContentSource (media.source), caption HTML in description, alt in params.alt
  if (format === 'image') {
    return (
      <LmsImageBlob
        key={url}
        name={name}
        url={url}
        captionHtml={lesson.description}
        alt={lesson.params?.alt}
        completed={alreadyDone}
        onComplete={onComplete}
      />
    );
  }

  // text_and_media blocks (Intro, Hook, Concept, Analysis, Objectives, Summary, FAQ, Text): read in the app
  if (format === 'text_and_media' || subFormat.toLowerCase().startsWith('text')) {
    const isMediaFile = IMAGE_EXTENSION_REGEX.test(url) || VIDEO_EXTENSION_REGEX.test(url) || Boolean(embed);
    return (
      <TextLessonBlob
        name={name}
        kind={kind}
        html={lesson.description}
        faqs={kind === 'faq' && Array.isArray(lesson.params?.faqs) ? lesson.params.faqs : undefined}
        linkUrl={url && !isMediaFile ? url : undefined}
        completed={alreadyDone}
        onComplete={onComplete}
      />
    );
  }

  if (IMAGE_EXTENSION_REGEX.test(url)) {
    return <ImageBlob name={name} contentUrl={url} description={lesson.description} onComplete={onComplete} />;
  }

  if (embed) return <Frame title={name} src={embed} />;
  if (VIDEO_EXTENSION_REGEX.test(url)) {
    return <VideoBlob name={name} contentUrl={url} onProgress={onProgress} onComplete={onComplete} />;
  }

  // text_and_media: the lesson text, with the linked page (external.url / discord.url) alongside
  return (
    <>
      {(lesson.description || !url) && (
        <TextCardBlob name={name} body={lesson.description} description={lesson.description} onComplete={onComplete} />
      )}
      {url && (
        <NoticeCard message="This lesson opens in a separate page." actionLabel="Open lesson" href={url} onAction={() => onComplete()} />
      )}
    </>
  );
};

export default LmsLessonBlob;
