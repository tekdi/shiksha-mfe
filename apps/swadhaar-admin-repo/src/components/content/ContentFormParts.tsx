import RichTextField from './RichTextField';
import React from 'react';
import { renderRequiredLabel } from '@/components/common/RequiredLabel';
import Link from 'next/link';
import { Alert, Box, Button, Chip, FormControl, MenuItem, Paper, TextField, Typography } from '@mui/material';
import SearchSelect from '@/components/common/SearchSelect';

/** Shared building blocks for the content library create/edit pages (video, PDF, assessment). */

/** A lesson created from a form opened inside the section editor, to be added to the section straight away. */
export interface CreatedLessonItem {
  lessonId: string;
  title: string;
  /** Video link or stored file path */
  url: string;
  /** "10 min", or '' when not given */
  duration: string;
}

export interface LessonFormProps {
  /** Opened in a dialog of the section editor: saving publishes the lesson and hands it back instead of leaving */
  embedded?: {
    onCreated: (item: CreatedLessonItem) => void;
    onCancel: () => void;
  };
}

/** Id of the lesson in the POST /lms-service/v1/lessons response */
export const readCreatedLessonId = (data: any): string =>
  data?.result?.lessonId || data?.result?.id || data?.lessonId || data?.id || '';

export const CARD_SX = {
  border: '1px solid #D6D3CC',
  borderRadius: '10px',
  backgroundColor: '#FFFFFF',
  overflow: 'hidden',
};

export const OUTLINED_FIELD_SX = {
  '& .MuiOutlinedInput-root': {
    borderRadius: '6px',
    backgroundColor: '#FFFFFF',
    fontSize: '14px',
    '& fieldset': { borderColor: '#BDB9B1' },
    '&:hover fieldset': { borderColor: '#1F1E1C' },
    '&.Mui-focused fieldset': { borderColor: '#E6873C' },
  },
};

export const FIELD_LABEL_SX = { fontSize: '13px', fontWeight: 600, color: '#1F1E1C' };

const BREADCRUMB_LINK_STYLE: React.CSSProperties = {
  color: '#6B6862',
  textDecoration: 'none',
  transition: 'color 0.2s',
};

const highlightLink = (e: React.MouseEvent<HTMLAnchorElement>) => {
  e.currentTarget.style.color = '#E6873C';
};

const resetLink = (e: React.MouseEvent<HTMLAnchorElement>) => {
  e.currentTarget.style.color = '#6B6862';
};

const SECONDARY_BUTTON_SX = {
  borderColor: '#D6D3CC',
  color: '#1F1E1C',
  textTransform: 'none',
  fontWeight: 500,
  fontSize: '14px',
  borderRadius: '6px',
  height: 38,
  px: 2.2,
  backgroundColor: '#FFFFFF',
} as const;

interface ContentFormHeaderProps {
  /** Breadcrumb entry between "Content library" and the page title, e.g. Videos. */
  sectionLabel: string;
  sectionHref: string;
  title: string;
  saveLabel: string;
  onCancel: () => void;
  onSave: () => void;
  /** When omitted, the "Save as draft" button is not shown. */
  onSaveDraft?: () => void;
  saveDraftLabel?: string;
  /** Disables both save buttons until the mandatory fields are filled. */
  saveDisabled?: boolean;
  /** In a dialog there is no page to go back to, so the breadcrumb is left out */
  hideBreadcrumb?: boolean;
}

export const ContentFormHeader: React.FC<ContentFormHeaderProps> = ({
  sectionLabel,
  sectionHref,
  title,
  saveLabel,
  onCancel,
  onSave,
  onSaveDraft,
  saveDraftLabel = 'Save as draft',
  saveDisabled = false,
  hideBreadcrumb = false,
}) => (
  <>
    {/* Breadcrumb Navigation */}
    {!hideBreadcrumb && (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, mb: 2, fontSize: '13px', color: '#6B6862' }}>
      <span>Learning</span>
      <span>/</span>
      <Link href="/content" style={BREADCRUMB_LINK_STYLE} onMouseEnter={highlightLink} onMouseLeave={resetLink}>
        Content library
      </Link>
      <span>/</span>
      <Link href={sectionHref} style={BREADCRUMB_LINK_STYLE} onMouseEnter={highlightLink} onMouseLeave={resetLink}>
        {sectionLabel}
      </Link>
      <span>/</span>
      <Typography component="span" sx={{ color: '#1F1E1C', fontWeight: 600, fontSize: '13px' }}>
        {title}
      </Typography>
    </Box>
    )}

    {/* Header & Action Bar */}
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        mb: 3,
        flexWrap: 'wrap',
        gap: 2,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="h4" sx={{ fontWeight: 700, color: '#1F1E1C', fontSize: '26px' }}>
          {title}
        </Typography>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Button
          variant="outlined"
          onClick={onCancel}
          sx={{ ...SECONDARY_BUTTON_SX, '&:hover': { backgroundColor: '#F3F4F6', borderColor: '#BDB9B1' } }}
        >
          Cancel
        </Button>

        {onSaveDraft && (
          <Button
            variant="outlined"
            onClick={onSaveDraft}
            disabled={saveDisabled}
            sx={{
              ...SECONDARY_BUTTON_SX,
              '&:hover': { backgroundColor: '#FDF3E9', borderColor: '#E6873C', color: '#E6873C' },
            }}
          >
            {saveDraftLabel}
          </Button>
        )}

        <Button
          variant="contained"
          onClick={onSave}
          disabled={saveDisabled}
          sx={{
            backgroundColor: '#E6873C',
            color: '#FFFFFF',
            textTransform: 'none',
            fontWeight: 600,
            fontSize: '14px',
            borderRadius: '6px',
            height: 38,
            px: 2.5,
            boxShadow: 'none',
            '&:hover': { backgroundColor: '#C66C23', boxShadow: 'none' },
          }}
        >
          {saveLabel}
        </Button>
      </Box>
    </Box>
  </>
);

interface FormAlertsProps {
  error: string | null;
  successMsg: string | null;
  onCloseError: () => void;
  onCloseSuccess: () => void;
}

export const FormAlerts: React.FC<FormAlertsProps> = ({ error, successMsg, onCloseError, onCloseSuccess }) => (
  <>
    {error && (
      <Alert severity="error" sx={{ mb: 2.5, borderRadius: '6px' }} onClose={onCloseError}>
        {error}
      </Alert>
    )}
    {successMsg && (
      <Alert severity="success" sx={{ mb: 2.5, borderRadius: '6px' }} onClose={onCloseSuccess}>
        {successMsg}
      </Alert>
    )}
  </>
);

export const FormCardHeader: React.FC<{ title: string }> = ({ title }) => (
  <Box sx={{ px: 2.5, py: 1.8, borderBottom: '1px solid #ECEAE5' }}>
    <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>{renderRequiredLabel(title)}</Typography>
  </Box>
);

interface LabeledTextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  /** Shown in red under the field; also outlines it */
  error?: string;
  /** Numeric keypad and a length limit, for number-only values */
  numeric?: { maxLength: number };
}

/** Label + small outlined text field (+ optional muted hint) used by the content forms. */
export const LabeledTextField: React.FC<LabeledTextFieldProps> = ({ label, value, onChange, placeholder, hint, error, numeric }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
    <Typography component="label" sx={FIELD_LABEL_SX}>
      {renderRequiredLabel(label)}
    </Typography>
    <TextField
      fullWidth
      size="small"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      error={Boolean(error)}
      helperText={error || undefined}
      inputProps={numeric ? { inputMode: 'numeric', maxLength: numeric.maxLength } : undefined}
      sx={OUTLINED_FIELD_SX}
    />
    {hint && !error && (
      <Typography variant="caption" sx={{ color: '#6B6862', fontSize: '12px' }}>
        {hint}
      </Typography>
    )}
  </Box>
);

interface DescriptionFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
}

/** Description box with a working B / I / U / List / Link toolbar; the value is HTML. */
export const DescriptionField: React.FC<DescriptionFieldProps> = ({
  value,
  onChange,
  placeholder,
  label = 'Description (optional)',
}) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
    <Typography component="label" sx={FIELD_LABEL_SX}>
      {label}
    </Typography>
    <RichTextField value={value} onChange={onChange} placeholder={placeholder} />
  </Box>
);

interface LanguageSelectProps {
  value: string;
  onChange: (value: string) => void;
}

export const LanguageSelect: React.FC<LanguageSelectProps> = ({ value, onChange }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
    <Typography component="label" sx={FIELD_LABEL_SX}>
      {renderRequiredLabel('Language *')}
    </Typography>
    <FormControl size="small" fullWidth>
      <SearchSelect
        value={value}
        displayEmpty
        renderValue={(selected) => (selected ? String(selected) : <span style={{ color: '#9CA3AF' }}>Select language</span>)}
        onChange={(e) => onChange(e.target.value)}
        sx={{
          borderRadius: '6px',
          backgroundColor: '#FFFFFF',
          fontSize: '14px',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#BDB9B1' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#1F1E1C' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#E6873C' },
        }}
      >
        <MenuItem value="Hindi">Hindi</MenuItem>
        <MenuItem value="English">English</MenuItem>
      </SearchSelect>
    </FormControl>
  </Box>
);

const STATUS_CHIP_SX = { fontWeight: 600, fontSize: '11px', borderRadius: '4px', height: 22 };
const NOT_USED_LABEL = 'Not used in any course yet';

interface UsedInCardProps {
  usedIn: string;
  /** Caption shown when the item is linked, e.g. "This video is linked and used in the course curriculum." */
  linkedCaption: string;
  /** Hint shown when not used, e.g. "Add it to a section from the section editor (+ Video)." */
  addHint: string;
}

export const UsedInCard: React.FC<UsedInCardProps> = ({ usedIn, linkedCaption, addHint }) => {
  const isUsed = Boolean(usedIn) && usedIn !== NOT_USED_LABEL;
  return (
    <Paper elevation={0} sx={CARD_SX}>
      <FormCardHeader title="Used in" />
      <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {isUsed ? (
            <>
              <Chip label="In course" size="small" sx={{ ...STATUS_CHIP_SX, backgroundColor: '#E8F5E9', color: '#2E7D32' }} />
              <Typography sx={{ fontSize: '14px', fontWeight: 600, color: '#1F1E1C' }}>{usedIn}</Typography>
            </>
          ) : (
            <>
              <Chip label="Not in course" size="small" sx={{ ...STATUS_CHIP_SX, backgroundColor: '#F3F4F6', color: '#6B7280' }} />
              <Typography sx={{ fontSize: '14px', color: '#6B6862' }}>{NOT_USED_LABEL}.</Typography>
            </>
          )}
        </Box>
        <Typography variant="caption" sx={{ color: isUsed ? '#6B6862' : '#8A867F', fontSize: '12px' }}>
          {isUsed ? linkedCaption : addHint}
        </Typography>
      </Box>
    </Paper>
  );
};
