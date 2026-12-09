import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { Box, Typography, Paper, Grid, Table, TableHead, TableBody, TableRow, TableCell, CircularProgress, LinearProgress, Alert, Button, FormControl, InputLabel, MenuItem } from '@mui/material';
import SearchSelect from '@/components/common/SearchSelect';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import CheckIcon from '@mui/icons-material/Check';
import Papa from 'papaparse';
import { TFunction } from 'i18next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import nextI18NextConfig from '../../../next-i18next.config.js';
import { bulkImportUsers, getTenantRoles, TenantRole } from '@/services/UserService';
import { getCohortSearch } from '@/services/CohortService';
import { apiErrorMessage } from '@/utils/concurrency';
import { readXlsxRows } from '@/utils/readXlsx';
import { DEFAULT_USER_ROLE_ID } from '@/utils/userPayloadBuilder';
import { NEUTRAL } from '@/styles/customTheme';

interface FailedRowItem {
  rowNum: string;
  phone: string;
  email: string;
  reason: string;
}

interface GroupOption {
  id: string;
  name: string;
}

// Columns of the import file
const MANDATORY_COLUMNS = ['full_name', 'email', 'phone', 'gender', 'state', 'district', 'branch', 'role'];
// full_name holds the first and last name together; it is quoted so spreadsheet apps keep it in one cell
const TEMPLATE_CSV = `${MANDATORY_COLUMNS.join(',')}\n"Rohan Deshmukh",rohan.deshmukh@example.com,9876543212,male,Maharashtra,Pune,Pune,Trainer\n`;

// The server decides the file type from its MIME type, so an Excel or CSV file the browser did not label is labelled here
const FILE_MIME_TYPES: Record<string, string> = {
  csv: 'text/csv',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const fileExtension = (name: string): string => name.split('.').pop()?.toLowerCase() || '';
const isExcelFile = (file: File | null): boolean => ['xls', 'xlsx'].includes(fileExtension(file?.name || ''));
/**
 * The import API reads firstName, lastName, email and mobile ("Missing required fields (email, firstName, lastName)"),
 * while the template has full_name and phone. A CSV row is rewritten to the API's columns before it is sent:
 * full_name is split into first and last name, and phone becomes mobile. Other columns pass through.
 */
const toApiRow = (row: Record<string, string>): Record<string, string> => {
  const out: Record<string, string> = {};
  Object.entries(row).forEach(([key, value]) => {
    out[key.trim()] = typeof value === 'string' ? value.trim() : value;
  });
  if (out.full_name !== undefined) {
    const [first = '', ...rest] = out.full_name.split(/\s+/).filter(Boolean);
    out.firstName = out.firstName || first;
    out.lastName = out.lastName || rest.join(' ');
    delete out.full_name;
  }
  if (out.phone !== undefined) {
    out.mobile = out.mobile || out.phone;
    delete out.phone;
  }
  return out;
};

const withMimeType = (file: File): File => {
  const type = FILE_MIME_TYPES[fileExtension(file.name)];
  return type && file.type !== type ? new File([file], file.name, { type }) : file;
};

const EMPTY_VALUE = '-';
const WHITE = '#FFFFFF';
const CARD_BORDER = `1px solid ${NEUTRAL.border}`;

const hasCellValue = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim() !== '';
  return value !== null && value !== undefined;
};

const firstText = (...values: unknown[]): string => {
  const found = values.find((v) => typeof v === 'string' || typeof v === 'number');
  return found === undefined ? EMPTY_VALUE : String(found);
};

// A failure of the import response: the API names the row and the user in its own keys
const toFailedRow = (failure: any, index: number): FailedRowItem => ({
  rowNum: firstText(failure?.row, failure?.rowNumber, failure?.rowNum, index + 2),
  phone: firstText(failure?.mobile, failure?.phone),
  email: firstText(failure?.email),
  reason: firstText(failure?.error, failure?.reason, failure?.message, failure?.errmsg),
});

const STEP_ACTIVE_COLOR = '#E6873C';

/** Step 2 is orange while active and dark once completed. */
const getStepTwoBackground = (step: number): string => (step === 2 ? STEP_ACTIVE_COLOR : NEUTRAL.ink);

const downloadCsv = (csvContent: string, fileName: string) => {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

interface StepConfig {
  label: string;
  content: React.ReactNode;
  filled: boolean;
  fillColor: string;
  active: boolean;
  activeColor: string;
}

const renderStep = ({ label, content, filled, fillColor, active, activeColor }: StepConfig) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
    <Box
      sx={{
        width: 24,
        height: 24,
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '12px',
        fontWeight: 600,
        backgroundColor: filled ? fillColor : WHITE,
        color: filled ? WHITE : NEUTRAL.muted,
        border: filled ? 'none' : `1.5px solid ${NEUTRAL.borderStrong}`,
      }}
    >
      {content}
    </Box>
    <Typography
      sx={{
        fontSize: '14px',
        fontWeight: active ? 600 : 500,
        color: active ? activeColor : NEUTRAL.muted,
      }}
    >
      {label}
    </Typography>
  </Box>
);

const renderStepDivider = (filled: boolean) => (
  <Box
    sx={{
      width: 36,
      height: '1px',
      backgroundColor: filled ? NEUTRAL.ink : NEUTRAL.borderStrong,
    }}
  />
);

export default function BulkUploadUsersPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Stepper state: 1: Upload file, 2: Validate & Process, 3: Summary
  const [step, setStep] = useState<number>(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rowCount, setRowCount] = useState<number>(0);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [roles, setRoles] = useState<TenantRole[]>([]);
  const [cohortId, setCohortId] = useState<string>('');
  const [roleId, setRoleId] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Processing & Results states
  const [createdCount, setCreatedCount] = useState<number>(0);
  const [failedRows, setFailedRows] = useState<FailedRowItem[]>([]);

  // Without a chosen role the users are created as Trainers
  const defaultRoleId =
    roles.find((r) => r.code === 'trainer')?.id || DEFAULT_USER_ROLE_ID;

  // Groups and roles to import into
  useEffect(() => {
    getCohortSearch({ limit: 100, offset: 0, sort: ['name', 'asc'], filters: { status: ['active'] } })
      .then((res) => {
        const list = res?.result?.results?.cohortDetails || [];
        setGroups(list.map((g: any) => ({ id: g.cohortId, name: g.name })));
      })
      .catch(() => setGroups([]));
    getTenantRoles().then(setRoles).catch(() => setRoles([]));
  }, []);

  // 1. Template Download Handler
  const handleDownloadTemplate = () => downloadCsv(TEMPLATE_CSV, 'users_bulk_template.csv');

  // 2. File Selection Handler (the rows are only counted here; the API validates them)
  const processUploadedFile = (chosen: File) => {
    setErrorMsg(null);
    if (!FILE_MIME_TYPES[fileExtension(chosen.name)]) {
      setSelectedFile(null);
      setRowCount(0);
      setErrorMsg('Upload a CSV or Excel (.xlsx, .xls) file.');
      return;
    }
    const file = withMimeType(chosen);
    setSelectedFile(file);
    if (fileExtension(file.name) === 'xlsx') {
      // An .xlsx is read here and sent as a CSV with the columns the API reads
      readXlsxRows(file)
        .then((all) => {
          const rows = all.filter((r) => Object.values(r).some(hasCellValue));
          setRowCount(rows.length);
          const csv = Papa.unparse(rows.map(toApiRow));
          setSelectedFile(new File([csv], file.name.replace(/\.xlsx$/i, '.csv'), { type: FILE_MIME_TYPES.csv }));
        })
        .catch((err) => {
          console.error('Excel parse error:', err);
          setSelectedFile(null);
          setRowCount(0);
          setErrorMsg('Could not read the Excel file. Save it as .xlsx or CSV and try again.');
        });
      return;
    }
    if (isExcelFile(file)) {
      // An old .xls cannot be read here; the server reads it, so it needs the API's column names
      setRowCount(0);
      return;
    }

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: (results) => {
        const rows = results.data.filter((r) => Object.values(r).some(hasCellValue));
        setRowCount(rows.length);
        // The file that is sent has the columns the API reads
        const csv = Papa.unparse(rows.map(toApiRow));
        setSelectedFile(new File([csv], file.name, { type: FILE_MIME_TYPES.csv }));
      },
      error: (err) => {
        console.error('CSV parse error:', err);
        setErrorMsg(t('BULK_UPLOAD.ERRORS.PARSE_FAILED'));
      },
    });
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    setRowCount(0);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // 3. Import: one request creates the users of the file, adds them to the group and gives them the role
  const handleValidateAndCreate = async () => {
    if (!selectedFile || (!isExcelFile(selectedFile) && rowCount === 0)) {
      setErrorMsg(t('BULK_UPLOAD.ERRORS.NO_RECORDS'));
      return;
    }

    setStep(2);
    setErrorMsg(null);
    try {
      const result = await bulkImportUsers(selectedFile, cohortId, roleId || defaultRoleId);
      setCreatedCount(result?.successCount ?? 0);
      setFailedRows((result?.failures || []).map((row: any, index: number) => toFailedRow(row, index)));
      setStep(3); // Go to summary
    } catch (err: any) {
      setErrorMsg(apiErrorMessage(err) || t('BULK_UPLOAD.ERRORS.SERVER_ERROR'));
      setStep(1);
    }
  };

  // 4. Download Failed Rows CSV Handler
  const handleDownloadFailedRows = () => {
    if (failedRows.length === 0) return;

    let csvContent = 'Row,Phone,Email,Reason for failure\n';
    failedRows.forEach((item) => {
      csvContent += `"${item.rowNum}","${item.phone}","${item.email}","${item.reason.replaceAll('"', '""')}"\n`;
    });

    downloadCsv(csvContent, `failed_users_${Date.now()}.csv`);
  };

  // 5. Reset to Step 1 for corrected file upload
  const handleResetForCorrection = () => {
    setStep(1);
    setSelectedFile(null);
    setRowCount(0);
    setFailedRows([]);
    setCreatedCount(0);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <Box sx={{ py: 1, minHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
      {/* Top Breadcrumb */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          mb: 2.5,
          fontSize: '13px',
          color: '#6B6862',
        }}
      >
        <span>People</span>
        <span>/</span>
        <Link
          href="/users"
          style={{ color: '#6B6862', textDecoration: 'none', transition: 'color 0.2s' }}
          onMouseEnter={(e) => (e.currentTarget.style.color = '#E6873C')}
          onMouseLeave={(e) => (e.currentTarget.style.color = '#6B6862')}
        >
          Users
        </Link>
        <span>/</span>
        <Typography component="span" sx={{ color: '#1F1E1C', fontWeight: 600, fontSize: '13px' }}>
          Bulk upload
        </Typography>
      </Box>

      {/* Header and Stepper Progress Bar */}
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
        {/* Title and Subtitle */}
        <Box sx={{ maxWidth: '640px' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 0.8, flexWrap: 'wrap' }}>
            <Typography variant="h4" sx={{ fontWeight: 700, color: '#1F1E1C', fontSize: '26px' }}>
              {step === 3 ? t('BULK_UPLOAD.UPLOAD_SUMMARY') : t('BULK_UPLOAD.TITLE')}
            </Typography>
          </Box>
          <Typography variant="body2" sx={{ color: '#6B6862', fontSize: '14px', lineHeight: 1.5 }}>
            {step === 3
              ? `${selectedFile?.name || 'users_file.csv'} · ${t('BULK_UPLOAD.PROCESSED_SUFFIX')}`
              : t('BULK_UPLOAD.SUBTITLE')}
          </Typography>
        </Box>

        {/* 3-Step Stepper Progress Bar matching Prototype */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          {renderStep({
            label: t('BULK_UPLOAD.STEPPER.UPLOAD_FILE'),
            content: step > 1 ? <CheckIcon sx={{ fontSize: 14 }} /> : '1',
            filled: true,
            fillColor: NEUTRAL.ink,
            active: step === 1,
            activeColor: NEUTRAL.ink,
          })}
          {renderStepDivider(step >= 2)}
          {renderStep({
            label: t('BULK_UPLOAD.STEPPER.VALIDATE'),
            content: step > 2 ? <CheckIcon sx={{ fontSize: 14 }} /> : '2',
            filled: step >= 2,
            fillColor: getStepTwoBackground(step),
            active: step === 2,
            activeColor: STEP_ACTIVE_COLOR,
          })}
          {renderStepDivider(step >= 3)}
          {renderStep({
            label: t('BULK_UPLOAD.STEPPER.SUMMARY'),
            content: '3',
            filled: step === 3,
            fillColor: NEUTRAL.ink,
            active: step === 3,
            activeColor: NEUTRAL.ink,
          })}
        </Box>
      </Box>

      {/* Error Alert */}
      {errorMsg && (
        <Alert severity="error" sx={{ mb: 3, borderRadius: '6px' }} onClose={() => setErrorMsg(null)}>
          {errorMsg}
        </Alert>
      )}

      {/* ======================================================== */}
      {/* STEP 1: Upload File Layout (Left 8 cols, Right 4 cols)     */}
      {/* ======================================================== */}
      {step === 1 && (
        <Grid container spacing={3} sx={{ flex: 1 }}>
          {/* Left Column: Dropzone and File Card */}
          <Grid item xs={12} lg={8}>
            {/* Group and role the users are imported into */}
            <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
              <FormControl size="small" sx={{ minWidth: 240, flex: 1 }}>
                <InputLabel id="bulk-group-label" shrink>Group (optional)</InputLabel>
                <SearchSelect
                  labelId="bulk-group-label"
                  label="Group (optional)"
                  value={cohortId}
                  displayEmpty
                  notched
                  onChange={(e) => setCohortId(e.target.value)}
                >
                  <MenuItem value="">
                    <em>No group</em>
                  </MenuItem>
                  {groups.map((g) => (
                    <MenuItem key={g.id} value={g.id}>
                      {g.name}
                    </MenuItem>
                  ))}
                </SearchSelect>
              </FormControl>
              {/* <FormControl size="small" sx={{ minWidth: 240, flex: 1 }}>
                <InputLabel id="bulk-role-label" shrink>Role (optional)</InputLabel>
                <SearchSelect
                  labelId="bulk-role-label"
                  label="Role (optional)"
                  value={roleId}
                  displayEmpty
                  notched
                  onChange={(e) => setRoleId(e.target.value)}
                >
                  <MenuItem value="">
                    <em>Default (Trainer)</em>
                  </MenuItem>
                  {roles.filter((r) => r.isActive).map((r) => (
                    <MenuItem key={r.id} value={r.id}>
                      {r.label}
                    </MenuItem>
                  ))}
                </SearchSelect>
              </FormControl> */}
            </Box>

            {/* Dropzone Box */}
            <Box
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              sx={{
                height: 290,
                boxSizing: 'border-box',
                border: isDragging ? '2px dashed #E6873C' : '2px dashed #BDB9B1',
                borderRadius: '10px',
                backgroundColor: isDragging ? '#FDF8F3' : '#FFFFFF',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 1.5,
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                '&:hover': {
                  borderColor: '#E6873C',
                  backgroundColor: '#FCFAF7',
                },
              }}
            >
              <CloudUploadOutlinedIcon sx={{ fontSize: 44, color: isDragging ? '#E6873C' : '#3D3B37' }} />
              <Typography sx={{ fontSize: '16px', fontWeight: 600, color: '#1F1E1C' }}>
                {t('BULK_UPLOAD.DROP_PROMPT')}
              </Typography>
              <Typography sx={{ fontSize: '13px', color: '#6B6862' }}>
                {t('BULK_UPLOAD.FILE_TYPES')}
              </Typography>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                style={{ display: 'none' }}
                onChange={handleFileInputChange}
              />
            </Box>

            {/* Selected File Card */}
            {selectedFile && (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  p: 2,
                  mt: 2,
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #D6D3CC',
                  borderRadius: '8px',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.8 }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '6px',
                      backgroundColor: '#F4F3EF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      fontSize: '12px',
                      color: '#3D3B37',
                    }}
                  >
                    {isExcelFile(selectedFile) ? 'XLS' : 'CSV'}
                  </Box>
                  <Box>
                    <Typography sx={{ fontSize: '14px', fontWeight: 600, color: '#1F1E1C' }}>
                      {selectedFile.name}
                    </Typography>
                    <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
                      {isExcelFile(selectedFile) ? 'Excel file · rows are checked when you upload' : `${rowCount} rows detected`}
                    </Typography>
                  </Box>
                </Box>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={handleRemoveFile}
                  sx={{
                    height: 34,
                    borderColor: '#D6D3CC',
                    color: '#374151',
                    textTransform: 'none',
                    fontWeight: 500,
                    fontSize: '13px',
                    borderRadius: '6px',
                    '&:hover': {
                      backgroundColor: '#F9FAFB',
                      borderColor: '#9CA3AF',
                    },
                  }}
                >
                  Remove
                </Button>
              </Box>
            )}
          </Grid>

          {/* Right Column: File Requirements Card */}
          <Grid item xs={12} lg={4}>
            <Paper
              elevation={0}
              sx={{
                p: 2.5,
                backgroundColor: '#FFFFFF',
                border: '1px solid #D6D3CC',
                borderRadius: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              <Typography sx={{ fontSize: '15px', fontWeight: 600, color: '#1F1E1C' }}>
                File requirements
              </Typography>
              <Typography sx={{ fontSize: '13px', color: '#6B6862', lineHeight: 1.5 }}>
                One row per user. Every mandatory field must be filled in.
              </Typography>

              {/* Required Columns Chips */}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 }}>
                {MANDATORY_COLUMNS.map((col) => (
                  <Box
                    key={col}
                    sx={{
                      backgroundColor: '#F4F3EF',
                      border: '1px solid #D6D3CC',
                      borderRadius: '4px',
                      px: 1,
                      py: 0.4,
                      fontSize: '12px',
                      fontFamily: 'monospace',
                      color: '#3D3B37',
                    }}
                  >
                    {col}
                  </Box>
                ))}
              </Box>

              <Typography sx={{ fontSize: '12px', color: '#6B6862', lineHeight: 1.5 }}>
                The users are created with the role and added to the group chosen next to the file.
              </Typography>

              <Button
                variant="outlined"
                onClick={handleDownloadTemplate}
                sx={{
                  alignSelf: 'flex-start',
                  borderColor: '#D6D3CC',
                  color: '#1F1E1C',
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: '13px',
                  borderRadius: '6px',
                  px: 2,
                  py: 0.8,
                  '&:hover': {
                    borderColor: '#E6873C',
                    backgroundColor: '#FDF3E9',
                    color: '#E6873C',
                  },
                }}
              >
                Download template
              </Button>
            </Paper>
          </Grid>
        </Grid>
      )}

      {/* ======================================================== */}
      {/* STEP 2: Validating and Processing View                    */}
      {/* ======================================================== */}
      {step === 2 && (
        <Paper
          elevation={0}
          sx={{
            p: 6,
            my: 'auto',
            border: '1px solid #D6D3CC',
            borderRadius: '10px',
            backgroundColor: '#FFFFFF',
            textAlign: 'center',
            maxWidth: 580,
            mx: 'auto',
            width: '100%',
          }}
        >
          <CircularProgress sx={{ color: '#E6873C', mb: 3 }} size={52} thickness={4} />
          <Typography variant="h6" sx={{ fontWeight: 600, color: '#1F1E1C', mb: 1 }}>
            Validating and creating users…
          </Typography>
          <Typography variant="body2" sx={{ color: '#6B6862', mb: 3 }}>
            Importing the file, creating the accounts and adding them to the group.
          </Typography>
          <Box sx={{ width: '100%', mb: 1 }}>
            <LinearProgress
              variant="indeterminate"
              sx={{
                height: 8,
                borderRadius: 4,
                backgroundColor: '#F4F3EF',
                '& .MuiLinearProgress-bar': {
                  backgroundColor: '#E6873C',
                },
              }}
            />
          </Box>
        </Paper>
      )}

      {/* ======================================================== */}
      {/* STEP 3: Summary Results View                              */}
      {/* ======================================================== */}
      {step === 3 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1 }}>
          {/* 3 Metric Summary Tiles matching Prototype */}
          <Grid container spacing={2.5}>
            {/* Tile 1: Rows in file */}
            <Grid item xs={12} md={4}>
              <Paper
                elevation={0}
                sx={{
                  p: 2.5,
                  borderRadius: '10px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #D6D3CC',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.5,
                }}
              >
                <Typography sx={{ fontSize: '13px', color: '#6B6862', fontWeight: 500 }}>
                  Rows in file
                </Typography>
                <Typography sx={{ fontSize: '30px', fontWeight: 700, color: '#1F1E1C' }}>
                  {isExcelFile(selectedFile) ? createdCount + failedRows.length : rowCount}
                </Typography>
                <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
                  Total records detected in file
                </Typography>
              </Paper>
            </Grid>

            {/* Tile 2: Users created (Green) */}
            <Grid item xs={12} md={4}>
              <Paper
                elevation={0}
                sx={{
                  p: 2.5,
                  borderRadius: '10px',
                  backgroundColor: '#F6FBF7',
                  border: '1.5px solid #86B896',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.5,
                }}
              >
                <Typography sx={{ fontSize: '13px', color: '#1D5B34', fontWeight: 600 }}>
                  Users created
                </Typography>
                <Typography sx={{ fontSize: '30px', fontWeight: 700, color: '#1D5B34' }}>
                  {createdCount}
                </Typography>
                {/* <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
                  Welcome email / SMS sent to each
                </Typography> */}
              </Paper>
            </Grid>

            {/* Tile 3: Rows failed (Red) */}
            <Grid item xs={12} md={4}>
              <Paper
                elevation={0}
                sx={{
                  p: 2.5,
                  borderRadius: '10px',
                  backgroundColor: '#FDF6F6',
                  border: '1.5px solid #E3A3A3',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.5,
                }}
              >
                <Typography sx={{ fontSize: '13px', color: '#8A1C1C', fontWeight: 600 }}>
                  Rows failed
                </Typography>
                <Typography sx={{ fontSize: '30px', fontWeight: 700, color: '#8A1C1C' }}>
                  {failedRows.length}
                </Typography>
                <Typography sx={{ fontSize: '12px', color: '#6B6862' }}>
                  Not created — see reasons below
                </Typography>
              </Paper>
            </Grid>
          </Grid>

          {/* Failed Rows Table Section (if any failures) */}
          {failedRows.length > 0 && (
            <Box sx={{ mt: 1 }}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  mb: 1.8,
                  flexWrap: 'wrap',
                  gap: 1.5,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <Typography variant="h6" sx={{ fontSize: '18px', fontWeight: 600, color: '#1F1E1C' }}>
                    Failed rows
                  </Typography>
                  <Box
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      backgroundColor: '#FEF3C7',
                      color: '#B45309',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      fontWeight: 600,
                      px: 1,
                      py: 0.3,
                      borderRadius: '4px',
                    }}
                  >
                    PROPOSED
                  </Box>
                </Box>
                <Box sx={{ display: 'flex', gap: 1.5 }}>
                  <Button
                    variant="outlined"
                    onClick={handleDownloadFailedRows}
                    sx={{
                      borderColor: '#D6D3CC',
                      color: '#1F1E1C',
                      textTransform: 'none',
                      fontWeight: 500,
                      fontSize: '13px',
                      borderRadius: '6px',
                      height: 36,
                      px: 2,
                      backgroundColor: '#FFFFFF',
                      '&:hover': {
                        backgroundColor: '#F9FAFB',
                        borderColor: '#9CA3AF',
                      },
                    }}
                  >
                    Download failed rows
                  </Button>
                  <Button
                    variant="outlined"
                    onClick={handleResetForCorrection}
                    sx={{
                      borderColor: '#D6D3CC',
                      color: '#1F1E1C',
                      textTransform: 'none',
                      fontWeight: 500,
                      fontSize: '13px',
                      borderRadius: '6px',
                      height: 36,
                      px: 2,
                      backgroundColor: '#FFFFFF',
                      '&:hover': {
                        borderColor: '#E6873C',
                        backgroundColor: '#FDF3E9',
                        color: '#E6873C',
                      },
                    }}
                  >
                    {t('BULK_UPLOAD.COLUMNS.UPLOAD_CORRECTED_FILE')}
                  </Button>
                </Box>
              </Box>

              {/* Table */}
              <Paper
                elevation={0}
                sx={{
                  border: '1px solid #D6D3CC',
                  borderRadius: '8px',
                  backgroundColor: '#FFFFFF',
                  overflow: 'hidden',
                }}
              >
                <Table size="medium">
                  <TableHead sx={{ backgroundColor: '#F9FAFB' }}>
                    <TableRow>
                      <TableCell sx={{ width: '80px', fontWeight: 600, fontSize: '12px', color: '#6B7280' }}>
                        {t('BULK_UPLOAD.COLUMNS.ROW')}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, fontSize: '12px', color: '#6B7280' }}>
                        {t('BULK_UPLOAD.COLUMNS.PHONE')}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, fontSize: '12px', color: '#6B7280' }}>
                        {t('BULK_UPLOAD.COLUMNS.EMAIL')}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, fontSize: '12px', color: '#6B7280' }}>
                        {t('BULK_UPLOAD.COLUMNS.FAILURE_REASON')}
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {failedRows.map((fail) => (
                      <TableRow
                        key={`fail-${fail.rowNum}`}
                        sx={{
                          '&:last-child td': { borderBottom: 0 },
                          '&:hover': { backgroundColor: '#FDFBF9' },
                        }}
                      >
                        <TableCell sx={{ fontSize: '13px', color: '#1F1E1C', fontWeight: 500 }}>
                          #{fail.rowNum}
                        </TableCell>
                        <TableCell sx={{ fontSize: '13px', color: '#1F1E1C' }}>
                          {fail.phone}
                        </TableCell>
                        <TableCell sx={{ fontSize: '13px', color: '#1F1E1C' }}>
                          {fail.email}
                        </TableCell>
                        <TableCell sx={{ fontSize: '13px', color: '#DC2626', fontWeight: 500 }}>
                          {fail.reason}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Paper>
            </Box>
          )}
        </Box>
      )}

      {/* ======================================================== */}
      {/* Bottom Actions Bar matching Prototype                    */}
      {/* ======================================================== */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: 1.5,
          mt: 'auto',
          pt: 4,
        }}
      >
        {step === 1 && (
          <>
            <Button
              variant="outlined"
              onClick={() => router.push('/users')}
              sx={{
                borderColor: '#D6D3CC',
                color: '#1F1E1C',
                textTransform: 'none',
                fontWeight: 500,
                fontSize: '14px',
                borderRadius: '6px',
                height: 38,
                px: 2.5,
                backgroundColor: '#FFFFFF',
                '&:hover': {
                  backgroundColor: '#F9FAFB',
                  borderColor: '#9CA3AF',
                },
              }}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              disabled={!selectedFile || (!isExcelFile(selectedFile) && rowCount === 0)}
              onClick={handleValidateAndCreate}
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
                '&:hover': {
                  backgroundColor: '#C66C23',
                  boxShadow: 'none',
                },
                '&.Mui-disabled': {
                  backgroundColor: '#E5E7EB',
                  color: '#9CA3AF',
                },
              }}
            >
              Validate and create users
            </Button>
          </>
        )}

        {step === 3 && (
          <>
            <Button
              variant="outlined"
              onClick={() => router.push('/users')}
              sx={{
                borderColor: '#D6D3CC',
                color: '#1F1E1C',
                textTransform: 'none',
                fontWeight: 500,
                fontSize: '14px',
                borderRadius: '6px',
                height: 38,
                px: 2.5,
                backgroundColor: '#FFFFFF',
                '&:hover': {
                  backgroundColor: '#F9FAFB',
                  borderColor: '#9CA3AF',
                },
              }}
            >
              View created users
            </Button>
            <Button
              variant="contained"
              onClick={() => router.push('/users')}
              sx={{
                backgroundColor: '#E6873C',
                color: '#FFFFFF',
                textTransform: 'none',
                fontWeight: 600,
                fontSize: '14px',
                borderRadius: '6px',
                height: 38,
                px: 3,
                boxShadow: 'none',
                '&:hover': {
                  backgroundColor: '#C66C23',
                  boxShadow: 'none',
                },
              }}
            >
              Done
            </Button>
          </>
        )}
      </Box>
    </Box>
  );
}

export const getStaticProps = async ({ locale }: { locale: string }) => {
  return {
    props: {
      ...(await serverSideTranslations(locale || 'en', ['common'], nextI18NextConfig as any, ['en', 'mr', 'hi'])),
    },
  };
};
