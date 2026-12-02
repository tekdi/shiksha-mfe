'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Box, Button, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { SwadhaarBlockTypeIcon } from '@learner/components/Swadhaar/SwadhaarBlockTypeIcon';
import { BLOCK_KIND_LABELS, SwadhaarBlockKind } from '@learner/utils/swadhaarProgression';

const PRIMARY = '#E6873C';

const BLOCKED_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'form'];

/** The lesson text is HTML written by an admin; scripts, event handlers and javascript: links are removed before it is shown. */
export const sanitizeHtml = (html: string): string => {
  if (typeof window === 'undefined' || !html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  BLOCKED_TAGS.forEach((tag) => doc.querySelectorAll(tag).forEach((node) => node.remove()));
  doc.body.querySelectorAll('*').forEach((node) => {
    Array.from(node.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || ((name === 'href' || name === 'src') && value.startsWith('javascript:'))) {
        node.removeAttribute(attr.name);
      }
    });
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
  return doc.body.innerHTML;
};

export interface FaqPair {
  question?: string;
  /** HTML */
  answer?: string;
}

interface TextLessonBlobProps {
  name?: string;
  /** Block type from format/subFormat (Objectives, Summary, FAQ, Intro, …), shown as a label */
  kind?: SwadhaarBlockKind;
  /** The lesson text, as HTML (for an FAQ, the fallback when there are no question/answer pairs) */
  html?: string;
  /** FAQ block: params.faqs = [{ question, answer (HTML) }] */
  faqs?: FaqPair[];
  /** A page linked from the lesson (external.url) */
  linkUrl?: string;
  completed?: boolean;
  onComplete: () => void;
}

const HTML_SX = {
  fontSize: 14,
  color: '#374151',
  lineHeight: 1.7,
  '& p': { mb: 1.5 },
  '& ul, & ol': { pl: 2.5, mb: 1.5 },
  '& li': { mb: 0.75 },
  '& strong': { fontWeight: 700 },
  '& a': { color: PRIMARY, textDecoration: 'underline' },
  '& img': { maxWidth: '100%', height: 'auto' },
};

/**
 * Plays a text_and_media lesson (an Intro, Hook, Concept, Analysis, Objectives, Summary, FAQ or Text block of
 * a section). Opening the block completes it (the LMS also completes these on open).
 */
export const TextLessonBlob: React.FC<TextLessonBlobProps> = ({ kind = 'text', html, faqs, linkUrl, completed = false, onComplete }) => {
  const [done, setDone] = useState(completed);
  // The saved completion can arrive after the first render, and the same blob can be reused for the next lesson
  useEffect(() => {
    setDone(completed);
  }, [completed, html]);
  const body = useMemo(() => sanitizeHtml(html || ''), [html]);
  const faqItems = useMemo(
    () =>
      (Array.isArray(faqs) ? faqs : [])
        .filter((f) => f && (String(f.question || '').trim() || String(f.answer || '').trim()))
        .map((f) => ({ question: String(f.question || '').trim(), answer: sanitizeHtml(String(f.answer || '')) })),
    [faqs]
  );

  // Opened = done
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  useEffect(() => {
    if (completed) return;
    setDone(true);
    onCompleteRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html]);

  return (
    // The lesson player around this already shows the lesson title, so only the text and the button are shown here
    <Box sx={{ bgcolor: '#fff' }}>
      <Box sx={{ p: 2.5 }}>
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.4, mb: 2, borderRadius: '999px', bgcolor: 'rgba(230,135,60,0.1)' }}>
          <SwadhaarBlockTypeIcon format="text_and_media" subFormat={kindSubFormat(kind)} size={16} color={PRIMARY} />
          <Typography sx={{ fontSize: 11, fontWeight: 800, color: PRIMARY, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            {BLOCK_KIND_LABELS[kind]}
          </Typography>
        </Box>
        {kind === 'faq' && faqItems.length > 0 ? (
          <Box>
            {faqItems.map((item, idx) => (
              <Accordion
                key={idx}
                disableGutters
                elevation={0}
                sx={{ border: '1px solid #E5E7EB', borderRadius: '10px !important', mb: 1, '&:before': { display: 'none' } }}
              >
                <AccordionSummary expandIcon={<ExpandMoreRoundedIcon sx={{ color: PRIMARY }} />}>
                  <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#1F2937' }}>{item.question || `Question ${idx + 1}`}</Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ pt: 0 }}>
                  <Box sx={HTML_SX} dangerouslySetInnerHTML={{ __html: item.answer }} />
                </AccordionDetails>
              </Accordion>
            ))}
          </Box>
        ) : body ? (
          <Box sx={HTML_SX} dangerouslySetInnerHTML={{ __html: body }} />
        ) : (
          <Typography sx={{ fontSize: 14, color: '#6B7280' }}>This lesson has no text yet.</Typography>
        )}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2.5, gap: 1, flexWrap: 'wrap' }}>
          {linkUrl ? (
            <Button href={linkUrl} target="_blank" rel="noopener noreferrer" sx={{ textTransform: 'none', color: PRIMARY }}>
              Open linked page
            </Button>
          ) : (
            <span />
          )}
          {done && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <CheckCircleRoundedIcon sx={{ fontSize: 18, color: '#4CAF50' }} />
              <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#4CAF50' }}>Completed</Typography>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
};

/** subFormat of a text block kind, for its icon */
const kindSubFormat = (kind: SwadhaarBlockKind): string =>
  kind === 'text' || kind === 'lesson' ? 'text' : `text.${kind}`;

export default TextLessonBlob;
