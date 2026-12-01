import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete, Box, CircularProgress, TextField, Typography } from '@mui/material';
import FieldLabel from './FieldLabel';
import { inputSx } from './CommonTextField';
import { NEUTRAL } from '@/styles/customTheme';

export interface AsyncOption {
  value: string;
  label: string;
  /** Shown muted next to the label (e.g. an organisation code) */
  secondary?: string;
  /** A stored value that can no longer be picked (inactive or not in the list) */
  disabled?: boolean;
}

export interface AsyncSearchSelectProps {
  value: AsyncOption | null;
  onChange: (option: AsyncOption | null) => void;
  /** Loads the options for the typed text (server-side search) */
  fetchOptions: (search: string) => Promise<AsyncOption[]>;
  /** Options are loaded again when this changes (e.g. the district a branch list depends on) */
  fetchKey?: string;
  label?: React.ReactNode;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: boolean;
  helperText?: React.ReactNode;
  /** Muted hint below the field when there is no error */
  hint?: React.ReactNode;
  noOptionsText?: string;
  loadingText?: string;
  id?: string;
  debounceMs?: number;
}

/** Type-to-search dropdown whose options come from the server, with the admin's label-above layout. */
const AsyncSearchSelect: React.FC<AsyncSearchSelectProps> = ({
  value,
  onChange,
  fetchOptions,
  fetchKey = '',
  label,
  placeholder,
  required = false,
  disabled = false,
  error = false,
  helperText,
  hint,
  noOptionsText,
  loadingText,
  id,
  debounceMs = 300,
}) => {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  // What the admin typed; the selected option's label put back into the input is not a search
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<AsyncOption[]>([]);
  const [loading, setLoading] = useState(false);
  const fetchRef = useRef(fetchOptions);
  fetchRef.current = fetchOptions;

  // Options from another district (or similar) no longer apply
  useEffect(() => {
    setOptions([]);
  }, [fetchKey]);

  useEffect(() => {
    if (!open || disabled) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      fetchRef
        .current(search.trim())
        .then((rows) => {
          if (!cancelled) setOptions(rows);
        })
        .catch((err) => {
          console.error('Failed to load options:', err);
          if (!cancelled) setOptions([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, search, fetchKey, disabled, debounceMs]);

  // The current value stays in the list, so it is shown even when the search does not return it
  const shownOptions = useMemo(
    () => (value && !options.some((o) => o.value === value.value) ? [value, ...options] : options),
    [options, value]
  );

  return (
    <Box sx={{ width: '100%' }}>
      {label && <FieldLabel label={label} required={required} htmlFor={id} />}
      <Autocomplete
        id={id}
        size="small"
        fullWidth
        open={open}
        onOpen={() => {
          setSearch('');
          setOpen(true);
        }}
        onClose={() => setOpen(false)}
        value={value}
        onChange={(_, option) => onChange(option)}
        inputValue={inputValue}
        onInputChange={(_, text, reason) => {
          setInputValue(text);
          if (reason === 'input') setSearch(text);
          if (reason === 'clear') setSearch('');
        }}
        options={shownOptions}
        loading={loading}
        disabled={disabled}
        // Filtering happens on the server
        filterOptions={(opts) => opts}
        getOptionLabel={(option) => option.label}
        getOptionDisabled={(option) => Boolean(option.disabled)}
        isOptionEqualToValue={(option, selected) => option.value === selected.value}
        noOptionsText={noOptionsText}
        loadingText={loadingText}
        renderOption={(props, option) => (
          <li {...props} key={option.value}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, width: '100%' }}>
              <Typography sx={{ fontSize: '14px' }}>{option.label}</Typography>
              {option.secondary && (
                <Typography sx={{ fontSize: '12px', color: NEUTRAL.muted, whiteSpace: 'nowrap' }}>
                  {option.secondary}
                </Typography>
              )}
            </Box>
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={placeholder}
            error={error}
            helperText={helperText}
            InputProps={{
              ...params.InputProps,
              // Same look as the other inputs; Autocomplete keeps its own input padding
              sx: { ...inputSx, '& .MuiOutlinedInput-input, & .MuiSelect-select': undefined },
              endAdornment: (
                <>
                  {loading && open ? <CircularProgress color="inherit" size={16} /> : null}
                  {params.InputProps.endAdornment}
                </>
              ),
            }}
          />
        )}
      />
      {hint && !(error && helperText) && (
        <Typography sx={{ fontSize: '12px', color: NEUTRAL.muted, mt: 0.5 }}>{hint}</Typography>
      )}
    </Box>
  );
};

export default AsyncSearchSelect;
