'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';

const PRIMARY = '#E6873C';
const SUCCESS = '#4CAF50';

/**
 * pdf.js is not a dependency of the app, so it is loaded once from cdnjs at runtime (the same way the
 * certificate download loads html2canvas / jsPDF). The worker is cross-origin; pdf.js wraps it in a blob worker.
 */
const PDFJS_VERSION = '3.11.174';
const PDFJS_SRC = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;
const PDFJS_WORKER_SRC = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
/** The learner is at the end when the bottom of the last page is within this many pixels of view. */
const END_TOLERANCE_PX = 24;
/** Pages are drawn when they come within this distance of the visible area. */
const RENDER_AHEAD = '400px 0px';

let pdfjsPromise: Promise<any> | null = null;

const loadPdfJs = (): Promise<any> => {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  const w = window as any;
  const existing = w.pdfjsLib || w['pdfjs-dist/build/pdf'];
  if (existing) return Promise.resolve(existing);
  if (!pdfjsPromise) {
    pdfjsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PDFJS_SRC;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = () => {
        const lib = w.pdfjsLib || w['pdfjs-dist/build/pdf'];
        if (!lib) {
          pdfjsPromise = null;
          reject(new Error('pdf.js did not load'));
          return;
        }
        lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;
        resolve(lib);
      };
      script.onerror = () => {
        pdfjsPromise = null;
        script.remove();
        reject(new Error('pdf.js could not be downloaded'));
      };
      document.head.appendChild(script);
    });
  }
  return pdfjsPromise;
};

interface PdfScrollViewerProps {
  name: string;
  url: string;
  /** Already done (saved earlier): stays completed, nothing is reported again */
  completed: boolean;
  /** Called once, when the learner has scrolled to the end of the last page (or the whole PDF fits and is drawn) */
  onComplete: () => void;
}

/**
 * A PDF lesson drawn in the page with pdf.js inside its own scroll box. It is done only when the learner
 * scrolls to the end of the document; opening it, the file loading or "Open in new tab" do not complete it.
 * A short PDF that fits without scrolling is done once every page is drawn.
 */
export const PdfScrollViewer: React.FC<PdfScrollViewerProps> = ({ name, url, completed, onComplete }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<any>(null);
  const pagesRef = useRef<any[]>([]);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const wrapperRefs = useRef<(HTMLDivElement | null)[]>([]);
  const renderedRef = useRef<Set<number>>(new Set());
  const renderingRef = useRef<Set<number>>(new Set());
  const doneRef = useRef(completed);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  /** height / width of each page */
  const [ratios, setRatios] = useState<number[]>([]);
  const [width, setWidth] = useState(0);
  const [done, setDone] = useState(completed);
  const [reloadKey, setReloadKey] = useState(0);

  // A completion saved earlier can arrive after the first render
  useEffect(() => {
    if (completed) {
      doneRef.current = true;
      setDone(true);
    }
  }, [completed]);

  /* ── Load the document ── */
  useEffect(() => {
    let cancelled = false;
    let loadingTask: any = null;
    setStatus('loading');
    setRatios([]);
    renderedRef.current = new Set();
    renderingRef.current = new Set();
    pagesRef.current = [];
    loadPdfJs()
      .then(async (lib) => {
        if (cancelled) return;
        loadingTask = lib.getDocument({ url, withCredentials: false });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          pdf.destroy();
          return;
        }
        pdfRef.current = pdf;
        const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
        if (cancelled) return;
        pagesRef.current = pages;
        setRatios(
          pages.map((page: any) => {
            const viewport = page.getViewport({ scale: 1 });
            return viewport.width > 0 ? viewport.height / viewport.width : 1.414;
          })
        );
        setStatus('ready');
      })
      .catch((err) => {
        console.warn('[PDF] Could not open the document', url, err);
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
      try {
        loadingTask?.destroy();
        pdfRef.current?.destroy();
      } catch {
        /* already closed */
      }
      pdfRef.current = null;
    };
  }, [url, reloadKey]);

  /* ── Fit pages to the box width ── */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.floor(el.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  /* ── End-of-document check ── */
  const checkEnd = useCallback(() => {
    if (doneRef.current) return;
    const el = scrollRef.current;
    const numPages = pagesRef.current.length;
    if (!el || numPages === 0) return;
    const lastDrawn = renderedRef.current.has(numPages - 1);
    const scrollable = el.scrollHeight > el.clientHeight + END_TOLERANCE_PX;
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - END_TOLERANCE_PX;
    // Short PDF (fits without scrolling): done once every page is drawn
    const allDrawn = renderedRef.current.size >= numPages;
    if (lastDrawn && atEnd && (scrollable || allDrawn)) {
      doneRef.current = true;
      setDone(true);
      onCompleteRef.current();
    }
  }, []);

  /* ── Draw a page ── */
  const renderPage = useCallback(
    async (index: number) => {
      const page = pagesRef.current[index];
      const canvas = canvasRefs.current[index];
      if (!page || !canvas || !width || renderedRef.current.has(index) || renderingRef.current.has(index)) return;
      renderingRef.current.add(index);
      try {
        const base = page.getViewport({ scale: 1 });
        const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
        const viewport = page.getViewport({ scale: (width / base.width) * dpr });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('No canvas context');
        await page.render({ canvasContext: context, viewport }).promise;
        renderedRef.current.add(index);
        checkEnd();
      } catch (err) {
        console.warn(`[PDF] Page ${index + 1} could not be drawn`, err);
      } finally {
        renderingRef.current.delete(index);
      }
    },
    [width, checkEnd]
  );

  /* ── Draw pages as they come near the visible area ── */
  useEffect(() => {
    if (status !== 'ready' || !width || !scrollRef.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      ratios.forEach((_, i) => renderPage(i));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) renderPage(Number((entry.target as HTMLElement).dataset.pageIndex));
        });
      },
      { root: scrollRef.current, rootMargin: RENDER_AHEAD }
    );
    wrapperRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [status, width, ratios, renderPage]);

  return (
    <Box sx={{ bgcolor: '#fff' }}>
      <Box
        ref={scrollRef}
        onScroll={checkEnd}
        sx={{
          position: 'relative',
          height: { xs: '65vh', md: 560 },
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          bgcolor: '#E5E7EB',
        }}
      >
        {status === 'loading' && (
          <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5 }}>
            <CircularProgress size={32} sx={{ color: PRIMARY }} />
            <Typography sx={{ fontSize: 13, color: '#4B5563' }}>Loading document…</Typography>
          </Box>
        )}
        {status === 'error' && (
          <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5, px: 3, textAlign: 'center', bgcolor: '#fff' }}>
            <Typography sx={{ fontSize: 14, color: '#4B5563' }}>This document could not be shown here.</Typography>
            <Button variant="contained" onClick={() => setReloadKey((k) => k + 1)} sx={{ bgcolor: PRIMARY, textTransform: 'none', fontWeight: 700, boxShadow: 'none' }}>
              Try again
            </Button>
          </Box>
        )}
        {status === 'ready' &&
          ratios.map((ratio, i) => (
            <Box
              key={i}
              ref={(el: HTMLDivElement | null) => {
                wrapperRefs.current[i] = el;
              }}
              data-page-index={i}
              sx={{ width: '100%', height: width ? Math.round(width * ratio) : 'auto', mb: i < ratios.length - 1 ? '6px' : 0, bgcolor: '#fff' }}
            >
              <canvas
                ref={(el) => {
                  canvasRefs.current[i] = el;
                }}
                aria-label={`${name} – page ${i + 1} of ${ratios.length}`}
                style={{ display: 'block', width: '100%', height: '100%' }}
              />
            </Box>
          ))}
      </Box>
      <Box sx={{ p: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {/* Opening the file elsewhere is allowed but does not complete the lesson */}
        <Button href={url} target="_blank" rel="noopener noreferrer" sx={{ textTransform: 'none', color: PRIMARY }}>
          Open in new tab
        </Button>
        {done ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <CheckCircleRoundedIcon sx={{ fontSize: 18, color: SUCCESS }} />
            <Typography sx={{ fontSize: 13, fontWeight: 700, color: SUCCESS }}>Completed</Typography>
          </Box>
        ) : (
          <Typography sx={{ fontSize: 12, color: '#6B7280' }}>
            {status === 'ready' ? `${ratios.length} ${ratios.length === 1 ? 'page' : 'pages'} · ` : ''}Scroll to the end to complete
          </Typography>
        )}
      </Box>
    </Box>
  );
};

export default PdfScrollViewer;
