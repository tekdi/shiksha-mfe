import React from 'react';
import { Alert, Button } from '@mui/material';

interface DraftRestoredBannerProps {
  /** When the restored draft was last changed; nothing is shown when null */
  restoredAt: number | null;
  onDiscard: () => void;
}

/** Tells the admin that the form was filled from their unsaved draft, with a way to throw that draft away. */
const DraftRestoredBanner: React.FC<DraftRestoredBannerProps> = ({ restoredAt, onDiscard }) => {
  if (!restoredAt) return null;
  const when = new Date(restoredAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Alert
      severity="info"
      sx={{ mb: 2.5, borderRadius: '6px' }}
      action={
        <Button color="inherit" size="small" onClick={onDiscard} sx={{ textTransform: 'none', fontWeight: 600 }}>
          Discard draft
        </Button>
      }
    >
      Your unsaved changes from {when} were restored. Save or publish to keep them.
    </Alert>
  );
};

export default DraftRestoredBanner;
