import React, { useEffect, useState } from 'react';
import { Alert, Box } from '@mui/material';
import { useTranslation } from 'next-i18next';
import CommonDialog from '@/components/common/CommonDialog';
import CommonTextField from '@/components/common/CommonTextField';
import { createRole, Role, updateRole } from '@/services/MastersService';
import { apiErrorMessage } from '@/utils/concurrency';
import { cleanText, FormErrors, hasErrors, ROLE_NAME_MAX, RoleForm, validateRoleForm } from '@/utils/masters';

export interface RoleSaved {
  role: Role;
  mode: 'create' | 'edit';
}

export interface RoleFormDialogProps {
  open: boolean;
  /** The role to rename; none to add a new one */
  role?: Role | null;
  onClose: () => void;
  onSaved: (saved: RoleSaved) => void;
}

const EMPTY: RoleForm = { name: '' };

/**
 * Add a role (name only) or rename one. The role code is made from the name by the server and can't change.
 * A new role gets the same permissions as the Trainer role.
 */
const RoleFormDialog: React.FC<RoleFormDialogProps> = ({ open, role, onClose, onSaved }) => {
  const { t } = useTranslation();
  const isEdit = Boolean(role);
  const [form, setForm] = useState<RoleForm>(EMPTY);
  const [errors, setErrors] = useState<FormErrors<RoleForm>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(role ? { name: role.name } : EMPTY);
    setErrors({});
    setServerError(null);
  }, [open, role]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setForm({ name: value });
    setErrors({});
  };

  const handleSave = async () => {
    const found = validateRoleForm(form);
    setErrors(found);
    if (hasErrors(found)) return;
    if (role && cleanText(form.name) === role.name) {
      onClose();
      return;
    }

    setSaving(true);
    setServerError(null);
    try {
      if (role) {
        const result = await updateRole(role.roleId, { name: form.name });
        onSaved({ role: result.role, mode: 'edit' });
      } else {
        onSaved({ role: await createRole(form), mode: 'create' });
      }
    } catch (err) {
      setServerError(apiErrorMessage(err) || t('ADMINISTRATION.ERRORS.SAVE_FAILED'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <CommonDialog
      open={open}
      onClose={onClose}
      title={t(isEdit ? 'ADMINISTRATION.ROLE.EDIT_TITLE' : 'ADMINISTRATION.ROLE.CREATE_TITLE')}
      onConfirm={handleSave}
      confirmLabel={t(isEdit ? 'COMMON.SAVE' : 'ADMINISTRATION.ROLE.CREATE_CONFIRM')}
      loading={saving}
      disableBackdropClose
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
        {serverError && <Alert severity="error">{serverError}</Alert>}
        <CommonTextField
          id="role-name"
          label={t('ADMINISTRATION.ROLE.NAME')}
          required
          value={form.name}
          onChange={handleChange}
          error={Boolean(errors.name)}
          helperText={errors.name && t(errors.name)}
          hint={isEdit ? undefined : t('ADMINISTRATION.ROLE.NAME_HINT')}
          inputProps={{ maxLength: ROLE_NAME_MAX }}
        />
        {isEdit && role && (
          <CommonTextField
            id="role-code"
            label={t('ADMINISTRATION.ROLE.CODE')}
            disabled
            value={role.code}
            hint={t('ADMINISTRATION.ROLE.CODE_HINT')}
            onChange={() => undefined}
          />
        )}
        {!isEdit && <Alert severity="info">{t('ADMINISTRATION.ROLE.PERMISSIONS_NOTE')}</Alert>}
      </Box>
    </CommonDialog>
  );
};

export default RoleFormDialog;
