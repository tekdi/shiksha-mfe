'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import RadioButtonCheckedIcon from '@mui/icons-material/RadioButtonChecked';
import {
  updateSwadhaarAttemptProgress,
  fetchSwadhaarAttemptAnswers,
  swadhaarErrorMessage,
  fetchSwadhaarTest,
  fetchSwadhaarTestStatus,
  resumeSwadhaarTestAttempt,
  startSwadhaarLessonAttempt,
  saveSwadhaarTestAnswers,
  startSwadhaarTestAttempt,
  submitSwadhaarTestAttempt,
} from '@learner/utils/API/SwadhaarService';

const PRIMARY = '#E6873C';

interface TestOption {
  id: string;
  text: string;
}

interface TestQuestion {
  id: string;
  text: string;
  multiple: boolean;
  options: TestOption[];
}

export interface LmsTestBlobProps {
  testId: string;
  lessonId: string;
  courseId?: string;
  moduleId?: string;
  onComplete: () => void;
}

/** Questions of GET assessment/v1/tests/:id/hierarchy, flattened across sections. */
const readQuestions = (result: any): TestQuestion[] => {
  const root = result?.test ?? result ?? {};
  const raw: any[] = [
    ...(root.sections || []).flatMap((section: any) => (section.questions || []).map((item: any) => item.question ?? item)),
    ...(root.questions || []),
  ];
  return raw.map((q, qIdx) => ({
    id: q.questionId || q.id || `q-${qIdx}`,
    text: q.text || '',
    multiple: Boolean(q.allowPartialScoring) || String(q.type || '').includes('multi'),
    options: [...(q.options || [])]
      .sort((a: any, b: any) => (a.position ?? a.ordering ?? 0) - (b.position ?? b.ordering ?? 0))
      .map((opt: any, oIdx: number) => ({
        id: opt.questionOptionId || opt.optionId || opt.id || `o-${qIdx}-${oIdx}`,
        text: opt.text || '',
      })),
  }));
};

/** Saved answers of GET attempts/:id/resume/:userId as { questionId: optionIds[] } */
const readSavedAnswers = (saved: any): Record<string, string[]> => {
  const list: any[] = Array.isArray(saved) ? saved : saved?.answers || saved?.attempt?.answers || [];
  return Object.fromEntries(
    list
      .map(
        (a) =>
          [
            a.questionId,
            a.answer?.selectedOptionIds ||
              a.selectedOptionIds ||
              (a.userAnswer?.selectedOptions || []).map((o: any) => o.optionId),
          ] as const
      )
      .filter(([id, ids]) => id && ids.length > 0)
  );
};

/** Total marks of a test (its questions' marks) and its passing mark, which is a percentage of the total. */
const testMeta = (result: any) => {
  const root = result?.test ?? result ?? {};
  const questions: any[] = (root.sections || []).flatMap((section: any) => section.questions || []);
  const sum = questions.reduce((total, q) => total + (Number(q.marks) || 0), 0);
  // Task 53: passingPercentage is the server's pass rule; older tests kept the % in passingMarks
  const passingPercent = Number(root.passingPercentage ?? root.passingMarks) || 0;
  return { total: sum || Number(root.totalMarks) || 0, passingPercent };
};
type TestMeta = ReturnType<typeof testMeta>;

/** Passed when the score reaches the passing percentage of the total marks; null when that cannot be worked out. */
const passedByPercent = (score: unknown, meta: TestMeta): boolean | null => {
  const value = Number(score);
  if (!meta.total || score === undefined || score === null || Number.isNaN(value)) return null;
  // Every mark earned always passes, even when the pass mark is missing or the service reported F
  if (value >= meta.total) return true;
  if (!meta.passingPercent) return null;
  return (value / meta.total) * 100 >= meta.passingPercent;
};

// The assessment service answers result "P" (pass) or "F" (fail)
const hasFailed = (result: any): boolean => {
  const code = String(result?.result ?? result?.resultStatus ?? '').trim().toUpperCase();
  return result?.passed === false || code === 'F' || /FAIL/.test(code) || /fail/i.test(String(result?.status ?? ''));
};

const errorMessage = swadhaarErrorMessage;

/** 2.00 -> "2"; keeps up to two decimals only when the mark is fractional */
const fmt = (n: unknown): string => {
  const v = Number(n);
  return n === undefined || n === null || Number.isNaN(v) ? String(n ?? '') : String(Math.round(v * 100) / 100);
};

/** Lets the learner take an assessment lesson: read the questions, answer, and submit the attempt. */
export const LmsTestBlob: React.FC<LmsTestBlobProps> = ({ testId, lessonId, courseId, moduleId, onComplete }) => {
  const [title, setTitle] = useState('');
  const [questions, setQuestions] = useState<TestQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<any>(null);
  const [currentQ, setCurrentQ] = useState(0);
  // questionId -> answered correctly, from the answer sheet of the submitted attempt
  const [correctMap, setCorrectMap] = useState<Record<string, boolean>>({});
  const openedAt = useRef(Date.now());
  // Attempt the answers are saved to: the learner's in-progress one, or one started once when the lesson opens
  const attemptIdRef = useRef<string | undefined>(undefined);
  const [attemptNote, setAttemptNote] = useState<string | null>(null);
  // No attempts left: the questions are shown read-only with the learner's last answers
  const [reviewMode, setReviewMode] = useState(false);
  const [lastScore, setLastScore] = useState<string | null>(null);
  // Bumped by "Try again" to start a fresh attempt after a failed one
  const [retryKey, setRetryKey] = useState(0);
  const forceStartRef = useRef(false);
  // The LMS tracking row of this lesson (started below), the one a completed update goes to
  const lessonAttemptRef = useRef<string | undefined>(undefined);
  const metaRef = useRef<TestMeta>({ total: 0, passingPercent: 0 });

  /**
   * Marks the LMS lesson completed after a pass. Called on every pass: the assessment service updates the LMS
   * only in the background (and not at all when it answered F for a score that passes by percentage).
   */
  const reportPassToLms = async (rawScore?: unknown) => {
    const attemptId = lessonAttemptRef.current;
    if (!attemptId) {
      console.warn(`[TEST] No LMS attempt for lesson ${lessonId}; the pass was not saved`);
      return;
    }
    try {
      await updateSwadhaarAttemptProgress(attemptId, {
        status: 'completed',
        lessonId,
        totalContent: 100,
        currentPosition: 100,
        timeSpent: Math.round((Date.now() - openedAt.current) / 1000),
        completionPercentage: 100,
        ...(Number.isFinite(Number(rawScore)) && rawScore !== null && rawScore !== undefined ? { score: Number(rawScore) } : {}),
      });
    } catch (err) {
      console.warn(`[TEST] Could not save the pass for lesson ${lessonId}`, err);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setQuestions(null);
    setAnswers({});
    setSubmitted(null);
    setCurrentQ(0);
    setCorrectMap({});
    setLoadError(null);
    attemptIdRef.current = undefined;
    setAttemptNote(null);
    setReviewMode(false);
    setLastScore(null);
    const testPromise = fetchSwadhaarTest(testId).then((result) => {
      metaRef.current = testMeta(result);
      return result;
    });
    const prepareAttempt = async () => {
      await testPromise;
      // The LMS needs its own tracking row first, or the score never reaches the lesson
      if (courseId && moduleId) {
        const lessonAttempt = await startSwadhaarLessonAttempt(lessonId, courseId, moduleId).catch((err) => {
          console.warn(`[TEST] Could not start the lesson attempt for ${lessonId}`, err);
          return undefined;
        });
        lessonAttemptRef.current = lessonAttempt?.lessonTrackId || lessonAttempt?.attemptId || lessonAttempt?.id;
      }
      // "Try again" goes straight to a new attempt; opening the lesson decides the screen from the status
      const forceStart = forceStartRef.current;
      forceStartRef.current = false;
      const status = forceStart ? null : await fetchSwadhaarTestStatus(testId);
      if (status) {
        const resumeId = status.lastAttempt?.attemptId;
        if (status.canResume && resumeId) {
          attemptIdRef.current = resumeId;
          const saved = await resumeSwadhaarTestAttempt(resumeId).catch(() => null);
          return readSavedAnswers(saved);
        }
        // Only canAttempt decides: after a fail the attempts made can pass the attempts allowed
        const last = status.gradedAttempt ?? status.lastAttempt;
        const score = last?.score ?? last?.obtainedMarks;
        const total = metaRef.current.total || last?.totalMarks || last?.maxScore;
        // The pass mark is a percentage of the total, so the score decides, not the service's P/F
        const passed = passedByPercent(score, metaRef.current) ?? String(last?.result ?? '').toUpperCase() === 'P';
        if (!passed && status.canAttempt === true && (status.attemptsMade ?? 0) > 0) {
          // Last attempt failed: show its score with a Retake button
          setSubmitted({ score, totalMarks: total, result: 'F', fromStatus: true, attemptId: last?.attemptId });
          return {};
        }
        if (passed || status.canAttempt === false) {
          const underReview = !passed && (!last?.result || String(last?.reviewStatus ?? '').toUpperCase() === 'P');
          setAttemptNote(
            passed
              ? 'You have passed this assessment.'
              : underReview
                ? 'Your attempt is under review.'
                : 'You have no attempts left for this assessment.'
          );
          setReviewMode(true);
          if (score !== undefined && total !== undefined) setLastScore(`${fmt(score)} / ${fmt(total)}`);
          else if (score !== undefined) setLastScore(fmt(score));
          // A pass always completes the lesson from here: the service's own LMS update runs in the background
          // (and older tests may say F for a score that passes by percentage). Saving it again is harmless.
          if (passed) {
            await reportPassToLms(score);
            onComplete();
          }
          const given = last?.attemptId ? await fetchSwadhaarAttemptAnswers(last.attemptId).catch(() => null) : null;
          return readSavedAnswers(given);
        }
      }
      // start is called once here, never on Submit
      try {
        const attempt = await startSwadhaarTestAttempt(testId);
        attemptIdRef.current = attempt?.attemptId || attempt?.id;
      } catch (err: any) {
        const message = String(err?.response?.data?.params?.errmsg || err?.response?.data?.message || err?.message || '');
        if (!/maximum attempts|max attempts/i.test(message)) throw err;
        // The learner has already passed or has no attempts left: show that instead of a raw error
        setAttemptNote('You have no attempts left for this assessment.');
        setReviewMode(true);
      }
      return {};
    };
    Promise.all([testPromise, prepareAttempt()])
      .then(([result, savedAnswers]) => {
        if (cancelled) return;
        setTitle(result?.test?.title || result?.title || '');
        setQuestions(readQuestions(result));
        setAnswers(savedAnswers);
      })
      .catch((err) => !cancelled && setLoadError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [testId, lessonId, courseId, moduleId, retryKey]);

  useEffect(() => {
    const attemptId = submitted?.attemptId;
    if (!attemptId) return;
    let cancelled = false;
    fetchSwadhaarAttemptAnswers(attemptId)
      .then((sheet) => {
        if (cancelled) return;
        const list: any[] = Array.isArray(sheet) ? sheet : sheet?.answers || [];
        const map: Record<string, boolean> = {};
        list.forEach((a) => {
          if (a?.questionId && typeof a.isCorrect === 'boolean') map[a.questionId] = a.isCorrect;
        });
        setCorrectMap(map);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [submitted?.attemptId]);

  const allAnswered = useMemo(
    () => Boolean(questions?.length) && questions!.every((q) => (answers[q.id] || []).length > 0),
    [questions, answers]
  );

  const choose = (question: TestQuestion, optionId: string) => {
    setAnswers((prev) => {
      const current = prev[question.id] || [];
      if (!question.multiple) return { ...prev, [question.id]: [optionId] };
      return {
        ...prev,
        [question.id]: current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId],
      };
    });
  };

  const handleSubmit = async () => {
    if (!questions) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const attemptId = attemptIdRef.current;
      if (!attemptId) throw new Error(attemptNote || 'There is no active attempt to submit.');
      await saveSwadhaarTestAnswers(
        attemptId,
        questions.map((q) => ({ questionId: q.id, answer: { selectedOptionIds: answers[q.id] || [] } })),
        Math.round((Date.now() - openedAt.current) / 1000)
      );
      const result = await submitSwadhaarTestAttempt(attemptId);
      const byPercent = passedByPercent(result?.score ?? result?.obtainedMarks, metaRef.current);
      const failed = byPercent === null ? hasFailed(result) : !byPercent;
      const underReview = String(result?.reviewStatus ?? '').toUpperCase() === 'P';
      if (!failed && !underReview) {
        // Passed: the submitted assessment stays on screen to review, with the answers as given
        const score = result?.score ?? result?.obtainedMarks;
        const total = metaRef.current.total || result?.totalMarks || result?.maxScore;
        setAttemptNote('You have passed this assessment.');
        setLastScore(score !== undefined ? (total !== undefined ? `${fmt(score)} / ${fmt(total)}` : fmt(score)) : null);
        setReviewMode(true);
        setSubmitted({ score, totalMarks: total, result: 'P', passed: true, attemptId });
      } else {
        setSubmitted(failed ? { ...result, result: 'F', totalMarks: metaRef.current.total || result?.totalMarks, attemptId } : { ...result, attemptId });
      }
      // A failed attempt is recorded as submitted by the LMS, so only a pass unlocks the next lesson
      if (!failed && !underReview) {
        // Save the pass before moving on: the service's own LMS update is fire-and-forget, so the progress
        // reloaded after onComplete could otherwise still show the lesson unfinished
        await reportPassToLms(result?.score ?? result?.obtainedMarks);
        onComplete();
      }
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (loadError) {
    return (
      <Box sx={{ p: 3, textAlign: 'center', bgcolor: '#fff' }}>
        <Typography sx={{ fontSize: 14, color: '#B91C1C' }}>{loadError}</Typography>
      </Box>
    );
  }
  if (!questions) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 160 }}>
        <CircularProgress size={32} sx={{ color: PRIMARY }} />
      </Box>
    );
  }
  if (attemptNote && !attemptIdRef.current && !reviewMode) {
    return (
      <Box sx={{ p: 3, textAlign: 'center', bgcolor: '#fff' }}>
        <Typography sx={{ fontSize: 14, color: '#4B5563' }}>{attemptNote}</Typography>
      </Box>
    );
  }
  if (questions.length === 0) {
    return (
      <Box sx={{ p: 3, textAlign: 'center', bgcolor: '#fff' }}>
        <Typography sx={{ fontSize: 14, color: '#4B5563' }}>This assessment has no questions yet.</Typography>
      </Box>
    );
  }
  if (submitted) {
    const score = submitted.score ?? submitted.obtainedMarks;
    const total = submitted.totalMarks ?? submitted.maxScore;
    const underReview = String(submitted.reviewStatus ?? '').toUpperCase() === 'P';
    const failed = hasFailed(submitted);
    const passed = !failed && !underReview;
    const color = underReview ? '#3B82F6' : passed ? '#388E3C' : '#EF4444';
    const known = questions.filter((qq) => correctMap[qq.id] !== undefined);
    const correctCount = known.length ? known.filter((qq) => correctMap[qq.id]).length : undefined;
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, bgcolor: '#fff', p: 2 }}>
        <Box sx={{ border: '1px solid #E5E7EB', borderRadius: '16px', bgcolor: '#F9FAFB', p: 4, textAlign: 'center' }}>
          <Box sx={{ width: 96, height: 96, borderRadius: '50%', bgcolor: color, mx: 'auto', mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {passed ? (
              <svg width="42" height="42" viewBox="0 0 24 24" fill="none"><path d="M5 12L10 17L20 7" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
            ) : (
              <Typography sx={{ fontSize: 24, fontWeight: 900, color: '#fff' }}>
                {underReview ? '…' : score !== undefined && total ? `${Math.round((Number(score) / Number(total)) * 100)}%` : '✕'}
              </Typography>
            )}
          </Box>
          <Typography sx={{ fontSize: 22, fontWeight: 800, color }}>
            {underReview ? 'Submitted for review' : passed ? 'Quiz Passed!' : 'Not Passed'}
          </Typography>
          {!underReview && (
            <Typography sx={{ fontSize: 13, color: '#6B7280', mt: 0.5 }}>
              {passed
                ? 'Great job!'
                : `${metaRef.current.passingPercent ? `You need ${metaRef.current.passingPercent}% to pass. ` : ''}Retake this assessment to unlock the next lesson.`}
            </Typography>
          )}
        </Box>

        {score !== undefined && total !== undefined && !underReview && (
          <Box sx={{ border: '1px solid #E5E7EB', borderRadius: '16px', overflow: 'hidden' }}>
            <Box sx={{ bgcolor: '#1C2B4A', px: 2, py: 1 }}>
              <Typography sx={{ color: '#fff', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8 }}>Results</Typography>
            </Box>
            <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-around', textAlign: 'center' }}>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 24, color: '#1C2B4A' }}>
                  {correctCount ?? fmt(score)}
                  <Typography component="span" sx={{ fontSize: 14, color: '#9CA3AF', fontWeight: 600 }}>/{correctCount !== undefined ? questions.length : fmt(total)}</Typography>
                </Typography>
                <Typography sx={{ fontSize: 11, color: '#6B7280', fontWeight: 600 }}>Correct Answers</Typography>
              </Box>
              {correctCount !== undefined && (
                <Box>
                  <Typography sx={{ fontWeight: 800, fontSize: 24, color: '#1C2B4A' }}>{questions.length - correctCount}</Typography>
                  <Typography sx={{ fontSize: 11, color: '#6B7280', fontWeight: 600 }}>Wrong Answers</Typography>
                </Box>
              )}
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 24, color: '#1C2B4A' }}>
                  {fmt(score)}<Typography component="span" sx={{ fontSize: 14, color: '#9CA3AF', fontWeight: 600 }}>/{fmt(total)}</Typography>
                </Typography>
                <Typography sx={{ fontSize: 11, color: '#6B7280', fontWeight: 600 }}>Score</Typography>
              </Box>
            </Box>
          </Box>
        )}

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {questions.map((qq, i) => {
            const ok = correctMap[qq.id];
            const chosen = qq.options.filter((o) => (answers[qq.id] || []).includes(o.id)).map((o) => o.text).join(', ');
            return (
              <Box key={qq.id} sx={{ border: '1px solid #E5E7EB', borderRadius: '16px', p: 2 }}>
                <Typography sx={{ fontWeight: 800, fontSize: 15, color: '#1F2937' }}>Q{i + 1}: {qq.text}</Typography>
                {chosen && <Typography sx={{ fontSize: 12, color: '#6B7280', mt: 0.5 }}>Your answer: {chosen}</Typography>}
                {ok !== undefined && (
                  <Typography sx={{ fontSize: 11, fontWeight: 700, mt: 0.5, color: ok ? '#4CAF50' : '#EF4444' }}>{ok ? 'Correct' : 'Incorrect'}</Typography>
                )}
              </Box>
            );
          })}
        </Box>

        <Box sx={{ display: 'flex', gap: 1.5 }}>
          <Button
            fullWidth variant="outlined"
            onClick={() => { setCurrentQ(0); setSubmitted(null); setReviewMode(true); }}
            sx={{ borderColor: '#1C2B4A', color: '#1C2B4A', borderRadius: '12px', fontWeight: 700, textTransform: 'none', py: 1.5 }}
          >
            Review
          </Button>
          {failed && !underReview ? (
            <Button
              fullWidth variant="contained"
              onClick={() => { forceStartRef.current = true; setRetryKey((k) => k + 1); }}
              sx={{ bgcolor: PRIMARY, borderRadius: '12px', textTransform: 'none', fontWeight: 700, py: 1.5, boxShadow: 'none' }}
            >
              Retake
            </Button>
          ) : passed ? (
            <Button fullWidth variant="contained" disabled sx={{ borderRadius: '12px', textTransform: 'none', fontWeight: 700, py: 1.5, '&.Mui-disabled': { bgcolor: '#E5E7EB', color: '#9CA3AF' } }}>
              Quiz Passed ✓
            </Button>
          ) : null}
        </Box>
      </Box>
    );
  }

  const q = questions[Math.min(currentQ, questions.length - 1)];
  const isLast = currentQ >= questions.length - 1;
  const answered = (answers[q.id] || []).length > 0;
  const nextDisabled = !reviewMode && (!answered || (isLast && (!allAnswered || submitting)));

  return (
    <Box sx={{ bgcolor: '#fff', borderRadius: '16px', border: '1px solid #E5E7EB', p: 2 }}>
      {reviewMode && (
        <Typography sx={{ fontSize: 13, color: '#4B5563', mb: 2 }}>
          {attemptNote} Here are your answers.{lastScore ? ` Your score: ${lastScore}.` : ''}
        </Typography>
      )}
      <Typography sx={{ fontSize: 11, color: PRIMARY, fontWeight: 700, mb: 0.5 }}>
        Quiz · Question {currentQ + 1} of {questions.length}
      </Typography>
      <Typography sx={{ fontWeight: 700, fontSize: 16, color: '#1F2937', mb: 2, lineHeight: 1.5 }}>{q.text}</Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {q.options.map((opt, idx) => {
          const selected = (answers[q.id] || []).includes(opt.id);
          return (
            <Box
              key={opt.id}
              onClick={() => !reviewMode && choose(q, opt.id)}
              sx={{
                display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5,
                border: `2px solid ${selected ? PRIMARY : '#aaa8a8ff'}`,
                borderRadius: '12px', cursor: reviewMode ? 'default' : 'pointer',
                bgcolor: selected ? 'rgba(230,135,60,0.05)' : '#fff', transition: 'all 0.2s',
              }}
            >
              <Box sx={{ width: 32, height: 32, borderRadius: '8px', bgcolor: selected ? PRIMARY : '#E0E0E0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Typography sx={{ fontSize: 14, fontWeight: 800, color: selected ? '#fff' : '#6B7280' }}>{String.fromCharCode(65 + idx)}</Typography>
              </Box>
              <Typography sx={{ fontSize: 14, color: '#374151', fontWeight: selected ? 700 : 500, flex: 1 }}>{opt.text}</Typography>
              {selected ? <RadioButtonCheckedIcon sx={{ color: PRIMARY, fontSize: 24 }} /> : <RadioButtonUncheckedIcon sx={{ color: '#aaa8a8ff', fontSize: 24 }} />}
            </Box>
          );
        })}
      </Box>
      {!reviewMode && submitError && <Typography sx={{ fontSize: 13, color: '#B91C1C', mt: 1 }}>{submitError}</Typography>}
      <Box sx={{ display: 'flex', gap: 1.5, mt: 4 }}>
        {currentQ > 0 && (
          <Button
            fullWidth variant="outlined" onClick={() => setCurrentQ((n) => n - 1)}
            sx={{ borderColor: PRIMARY, color: PRIMARY, borderRadius: '12px', fontWeight: 800, textTransform: 'none', py: 1.8, fontSize: 15 }}
          >
            Previous
          </Button>
        )}
        {!(reviewMode && isLast) && (
          <Button
            fullWidth variant="contained" disabled={nextDisabled}
            onClick={() => (isLast ? handleSubmit() : setCurrentQ((n) => n + 1))}
            sx={{
              bgcolor: PRIMARY, color: '#fff', borderRadius: '12px', fontWeight: 800, textTransform: 'none', py: 1.8, fontSize: 15,
              boxShadow: '0 4px 12px rgba(230,135,60,0.25)', '&:hover': { bgcolor: '#D1752D' },
              '&.Mui-disabled': { bgcolor: '#F3F4F6', color: '#9CA3AF' },
            }}
          >
            {isLast ? (submitting ? 'Submitting…' : 'Submit') : 'Next Question'}
          </Button>
        )}
      </Box>
    </Box>
  );
};
