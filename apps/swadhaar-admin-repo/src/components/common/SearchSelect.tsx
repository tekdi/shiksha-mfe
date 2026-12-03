import React, { useState } from 'react';
import { InputAdornment, ListSubheader, MenuItem, Select, SelectProps, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useTranslation } from 'next-i18next';

const textOf = (node: React.ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
  return '';
};

/**
 * Drop-in replacement for MUI's <Select> that takes the same <MenuItem> children and adds a search box
 * at the top of the menu. Items whose value is empty or "all" (the "All …" / placeholder entries) and
 * disabled items stay visible while searching.
 */
function SearchSelect<T = unknown>({ children, MenuProps, onClose, ...props }: SelectProps<T>) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();

  let visible = 0;
  const items = React.Children.toArray(children).map((child) => {
    if (!React.isValidElement(child)) return child;
    const el = child as React.ReactElement<{ value?: unknown; disabled?: boolean; sx?: object; children?: React.ReactNode }>;
    const { value } = el.props;
    const pinned = value === '' || value === 'all' || el.props.disabled || value === undefined;
    const match = !needle || pinned || textOf(el.props.children).toLowerCase().includes(needle);
    if (match && !pinned) visible += 1;
    return match ? el : React.cloneElement(el, { sx: { ...el.props.sx, display: 'none' } });
  });

  return (
    <Select<T>
      {...props}
      onClose={(event) => {
        setQuery('');
        onClose?.(event);
      }}
      MenuProps={{
        ...MenuProps,
        autoFocus: false, // focus goes to the search box
        PaperProps: { ...MenuProps?.PaperProps, sx: { maxHeight: 360 } },
      }}
    >
      <ListSubheader sx={{ px: 1, pt: 1, pb: 1, lineHeight: 'normal', backgroundColor: 'background.paper' }}>
        <TextField
          size="small"
          fullWidth
          autoFocus
          value={query}
          placeholder={t('FILTERS.SEARCH_OPTIONS')}
          onChange={(e) => setQuery(e.target.value)}
          // Keys typed here must not move the menu's focus or pick an option (Escape still closes it)
          onKeyDown={(e) => {
            if (e.key !== 'Escape') e.stopPropagation();
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: 18, color: '#9CA3AF' }} />
              </InputAdornment>
            ),
            sx: { fontSize: '13px' },
          }}
        />
      </ListSubheader>
      {items}
      {needle && visible === 0 && (
        <MenuItem disabled sx={{ fontSize: '13px' }}>
          {t('FILTERS.NO_MATCHES')}
        </MenuItem>
      )}
    </Select>
  );
}

export default SearchSelect;
