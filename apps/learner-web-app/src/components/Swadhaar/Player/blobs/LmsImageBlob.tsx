'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ZoomInRoundedIcon from '@mui/icons-material/ZoomInRounded';
import BrokenImageRoundedIcon from '@mui/icons-material/BrokenImageRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { sanitizeHtml } from './TextLessonBlob';
import { SwadhaarBlockTypeIcon } from '@learner/components/Swadhaar/SwadhaarBlockTypeIcon';

const PRIMARY = '#E6873C';

interface LmsImageBlobProps {
  name: string;
  url: string;
  /** Caption, as HTML */
  captionHtml?: string;
  /** params.alt; the lesson title when missing */
  alt?: string;
  completed?: boolean;
  onComplete: () => void;
}

/**
 * An image block (format image). Uploaded images can be large (up to 10 MB), so the image loads lazily behind
 * a placeholder, fits the width, and opens full screen with pinch / wheel zoom on tap. Opening the block
 * completes it (the LMS also completes image lessons on open).
 */
export const LmsImageBlob: React.FC<LmsImageBlobProps> = ({ name, url, captionHtml, alt, completed = false, onComplete }) => {
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const caption = useMemo(() => sanitizeHtml(captionHtml || ''), [captionHtml]);
  const altText = (alt || '').trim() || name;

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  useEffect(() => {
    if (!completed) onCompleteRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => setState('loading'), [url, attempt]);

  // The URL is used as given (it may be signed); a retry remounts the image element
  const src = url;

  return (
    <Box sx={{ bgcolor: '#fff' }}>
      <Box sx={{ px: 2.5, pt: 2 }}>
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.4, borderRadius: '999px', bgcolor: 'rgba(230,135,60,0.1)' }}>
          <SwadhaarBlockTypeIcon format="image" subFormat="image" size={16} color={PRIMARY} />
          <Typography sx={{ fontSize: 11, fontWeight: 800, color: PRIMARY, textTransform: 'uppercase', letterSpacing: 0.5 }}>Image</Typography>
        </Box>
      </Box>

      <Box sx={{ p: 2 }}>
        {!url ? (
          <Typography sx={{ fontSize: 14, color: '#6B7280', textAlign: 'center', py: 4 }}>This image block has no image attached.</Typography>
        ) : state === 'error' ? (
          <Box sx={{ minHeight: 200, borderRadius: '8px', bgcolor: '#F3F4F6', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5, p: 3, textAlign: 'center' }}>
            <BrokenImageRoundedIcon sx={{ fontSize: 40, color: '#9CA3AF' }} />
            <Typography sx={{ fontSize: 13, color: '#4B5563' }}>The image could not be loaded.</Typography>
            <Button variant="outlined" onClick={() => setAttempt((a) => a + 1)} sx={{ textTransform: 'none', borderColor: PRIMARY, color: PRIMARY, fontWeight: 700 }}>
              Try again
            </Button>
          </Box>
        ) : (
          <Box
            role="button"
            aria-label={`Zoom image: ${altText}`}
            onClick={() => state === 'loaded' && setZoomOpen(true)}
            sx={{ position: 'relative', borderRadius: '8px', overflow: 'hidden', bgcolor: '#F3F4F6', minHeight: state === 'loaded' ? 0 : 220, cursor: state === 'loaded' ? 'zoom-in' : 'default' }}
          >
            {state === 'loading' && (
              <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                <CircularProgress size={28} sx={{ color: PRIMARY }} />
                <Typography sx={{ fontSize: 12, color: '#6B7280' }}>Loading image…</Typography>
              </Box>
            )}
            <Box
              component="img"
              key={`${src}-${attempt}`}
              src={src}
              alt={altText}
              loading="lazy"
              decoding="async"
              onLoad={() => setState('loaded')}
              onError={() => setState('error')}
              sx={{ display: 'block', width: '100%', height: 'auto', opacity: state === 'loaded' ? 1 : 0, transition: 'opacity 0.2s' }}
            />
            {state === 'loaded' && (
              <Box sx={{ position: 'absolute', bottom: 10, right: 10, bgcolor: 'rgba(0,0,0,0.6)', borderRadius: '50%', p: 0.5, display: 'flex' }}>
                <ZoomInRoundedIcon sx={{ color: '#fff', fontSize: 20 }} />
              </Box>
            )}
          </Box>
        )}

        {caption && <Box sx={{ mt: 1.5, fontSize: 13, color: '#374151', lineHeight: 1.6, '& p': { mb: 1 } }} dangerouslySetInnerHTML={{ __html: caption }} />}

        <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 0.5, mt: 1.5 }}>
          <CheckCircleRoundedIcon sx={{ fontSize: 18, color: '#4CAF50' }} />
          <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#4CAF50' }}>Completed</Typography>
        </Box>
      </Box>

      <Dialog fullScreen open={zoomOpen} onClose={() => setZoomOpen(false)} PaperProps={{ sx: { bgcolor: '#000' } }}>
        <Box sx={{ position: 'relative', width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ p: 2, display: 'flex', justifyContent: 'flex-end', position: 'absolute', top: 0, width: '100%', zIndex: 10 }}>
            <IconButton aria-label="Close" onClick={() => setZoomOpen(false)} sx={{ color: '#fff', bgcolor: 'rgba(255,255,255,0.2)', '&:hover': { bgcolor: 'rgba(255,255,255,0.3)' } }}>
              <CloseRoundedIcon />
            </IconButton>
          </Box>
          <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <TransformWrapper initialScale={1} minScale={1} maxScale={8} centerOnInit wheel={{ step: 0.1 }}>
              <TransformComponent
                wrapperStyle={{ width: '100%', height: '100%' }}
                contentStyle={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Box component="img" src={src} alt={altText} sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </TransformComponent>
            </TransformWrapper>
          </Box>
        </Box>
      </Dialog>
    </Box>
  );
};

export default LmsImageBlob;
