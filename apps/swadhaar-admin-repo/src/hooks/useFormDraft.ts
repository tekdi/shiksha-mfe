import { useCallback, useEffect, useRef, useState } from 'react';

const PREFIX = 'swadhaar-admin-draft:';
const SAVE_DELAY_MS = 500;

interface StoredDraft<T> {
  savedAt: number;
  values: T;
}

const readDraft = <T,>(key: string): StoredDraft<T> | null => {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && parsed.values ? parsed : null;
  } catch {
    return null;
  }
};

const removeDraft = (key: string) => {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    // storage blocked: nothing was kept
  }
};

interface UseFormDraftOptions<T> {
  /** One draft per form, e.g. "video:new" or "section:<courseId>:<moduleId>"; null turns drafts off */
  key: string | null;
  values: T;
  /** Nothing worth keeping yet (an untouched form): any stored draft is removed instead */
  hasContent: boolean;
  /** Restore runs once per key, when this is true (after the saved record has loaded, when editing) */
  ready?: boolean;
  /** Puts a stored draft back into the form */
  apply: (values: T) => void;
}

/**
 * Keeps an unsaved form in this browser while it is being filled, so leaving the page, reloading or closing the
 * tab before Save / Publish does not lose what was entered. The draft is put back the next time the form opens
 * and removed once the form is saved (clear) or discarded.
 */
export const useFormDraft = <T,>({ key, values, hasContent, ready = true, apply }: UseFormDraftOptions<T>) => {
  // When a restored draft was saved; null when the form did not start from a draft
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const restoredKey = useRef<string | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  // Saving stops after clear() until the form is edited again, so a save in flight does not bring the draft back
  const pausedRef = useRef(false);
  const serialized = JSON.stringify(values);
  const lastSerialized = useRef(serialized);

  useEffect(() => {
    if (!key || !ready || restoredKey.current === key) return;
    restoredKey.current = key;
    const draft = readDraft<T>(key);
    if (!draft) return;
    applyRef.current(draft.values);
    setRestoredAt(draft.savedAt);
  }, [key, ready]);

  useEffect(() => {
    if (!key || restoredKey.current !== key) return undefined;
    if (pausedRef.current) {
      if (serialized === lastSerialized.current) return undefined;
      pausedRef.current = false;
    }
    lastSerialized.current = serialized;
    const timer = setTimeout(() => {
      if (pausedRef.current) return;
      if (!hasContent) {
        removeDraft(key);
        return;
      }
      try {
        window.localStorage.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), values: JSON.parse(serialized) }));
      } catch {
        // storage full or blocked: the form still works, only without a draft
      }
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [key, serialized, hasContent]);

  /** Call after a successful save, or to throw the draft away */
  const clear = useCallback(() => {
    if (key) removeDraft(key);
    pausedRef.current = true;
    lastSerialized.current = serialized;
    setRestoredAt(null);
  }, [key, serialized]);

  return { restoredAt, clear };
};

export default useFormDraft;
