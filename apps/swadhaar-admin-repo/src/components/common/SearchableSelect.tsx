import React, { useMemo, useState } from 'react';
import { BaseSelectProps, InputAdornment, ListSubheader, MenuItem, Select, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useTranslation } from 'next-i18next';

export interface SearchableSelectOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
  /** Stays in the list while searching (e.g. "All districts") */
  pinned?: boolean;
}

/** Props of an outlined MUI Select (every Select in the admin is outlined) */
export type SearchableSelectProps = Omit<BaseSelectProps<string>, 'children' | 'renderValue' | 'multiple' | 'variant'> & {
  value: string;
  options: SearchableSelectOption[];
  /** Shown when the value is empty */
  placeholder?: string;
  /** Placeholder of the search box inside the menu */
  searchPlaceholder?: string;
  /** Text shown when nothing matches the search */
  noMatchesText?: string;
  /** Font size of the menu items */
  itemFontSize?: string;
};

const optionText = (option: SearchableSelectOption): string =>
  typeof option.label === 'string' || typeof option.label === 'number' ? String(option.label) : option.value;

/**
 * A Select with a search box at the top of its menu (A2): typing narrows the options by their label.
 * The closed control looks and behaves like a plain MUI Select, so it can replace one in place.
 */
const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  options,
  placeholder,
  searchPlaceholder,
  noMatchesText,
  itemFontSize = '13px',
  MenuProps,
  onClose,
  ...selectProps
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');

  // Options that do not match are hidden rather than removed, so the selected value always has its item
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return new Set(options.filter((o) => o.pinned || optionText(o).toLowerCase().includes(needle)).map((o) => o.value));
  }, [options, query]);
  const hasMatches = !matches || options.some((o) => !o.pinned && matches.has(o.value));

  const renderValue = (selected: string) => {
    const match = options.find((o) => o.value === selected);
    if (match && (selected || !placeholder)) return match.label;
    // Same as CommonSelect's placeholder item
    if (!selected && placeholder) return <em>{placeholder}</em>;
    return selected;
  };

  return (
    <Select
      {...selectProps}
      value={value}
      // Like a plain Select: an empty value shows nothing (a floating label stays inside) unless there is a placeholder
      displayEmpty={selectProps.displayEmpty ?? Boolean(placeholder)}
      renderValue={renderValue}
      onClose={(event) => {
        setQuery('');
        onClose?.(event);
      }}
      MenuProps={{
        ...MenuProps,
        // Focus goes to the search box, not to the first option
        autoFocus: false,
        PaperProps: { ...MenuProps?.PaperProps, sx: { maxHeight: 360 } },
      }}
    >
      <ListSubheader sx={{ px: 1, pt: 1, pb: 1, lineHeight: 'normal', backgroundColor: 'background.paper' }}>
        <TextField
          size="small"
          fullWidth
          autoFocus
          value={query}
          placeholder={searchPlaceholder || t('FILTERS.SEARCH_OPTIONS')}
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
      {options.map((o) => (
        <MenuItem
          key={o.value || '__empty'}
          value={o.value}
          disabled={o.disabled}
          sx={{ fontSize: itemFontSize, ...(matches && !matches.has(o.value) && { display: 'none' }) }}
        >
          {o.label}
        </MenuItem>
      ))}
      {!hasMatches && (
        <MenuItem disabled sx={{ fontSize: itemFontSize }}>
          {noMatchesText || t('FILTERS.NO_MATCHES')}
        </MenuItem>
      )}
    </Select>
  );
};

export default SearchableSelect;
