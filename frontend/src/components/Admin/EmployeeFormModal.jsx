import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  User,
  Briefcase,
  AlertCircle,
  AlertTriangle,
  Save,
  Upload,
  Trash2,
  Camera,
  Lock,
} from 'lucide-react';
import TrainerAvatar, { resolveMediaUrl } from '../UI/TrainerAvatar.jsx';
import SearchableCreatableSelect from './SearchableCreatableSelect.jsx';
import EmployeeBiometricFormSection from './EmployeeBiometricFormSection.jsx';
import employeeService from '../../services/employeeService.js';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

const EMPLOYMENT_TYPES = [
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'PART_TIME', label: 'Part-time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'TEMPORARY', label: 'Temporary' },
  { value: 'INTERN', label: 'Intern' },
];

const EMPLOYMENT_STATUSES = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'RESIGNED', label: 'Resigned' },
  { value: 'TERMINATED', label: 'Terminated' },
];

const EXIT_REQUIRED_STATUSES = ['INACTIVE', 'RESIGNED', 'TERMINATED'];

const toDateInput = (val) => {
  if (!val) return '';
  try {
    return new Date(val).toISOString().slice(0, 10);
  } catch {
    return '';
  }
};

const todayIso = () => new Date().toISOString().slice(0, 10);

const buildInitialForm = ({ mode, employee, branches, defaultBranchId }) => {
  if (mode === 'edit' && employee) {
    const devIds = Array.isArray(employee.assignedDeviceIds) && employee.assignedDeviceIds.length > 0
      ? employee.assignedDeviceIds.map((d) => String(d?._id || d))
      : employee.assignedDeviceId
        ? [String(employee.assignedDeviceId?._id || employee.assignedDeviceId)]
        : [];
    const inferredMode =
      employee.biometricConfigMode && ['CONFIGURE_LATER', 'CREATE_NEW', 'LINK_EXISTING'].includes(employee.biometricConfigMode)
        ? employee.biometricConfigMode
        : employee.biometricUserId
          ? 'LINK_EXISTING'
          : 'CONFIGURE_LATER';

    return {
      fullName: employee.fullName || '',
      employeeId: employee.employeeId || '',
      gender: employee.gender || '',
      dateOfBirth: toDateInput(employee.dateOfBirth),
      phone: employee.phone || '',
      email: employee.email || '',
      address: employee.address || '',
      department: employee.department || '',
      designation: employee.designation || '',
      branchId: String(employee.branchId?._id || employee.branchId || ''),
      joiningDate: toDateInput(employee.joiningDate) || todayIso(),
      employmentType: employee.employmentType || 'FULL_TIME',
      employmentStatus: employee.employmentStatus || 'ACTIVE',
      exitDate: toDateInput(employee.exitDate),
      biometricConfigMode: inferredMode,
      assignedDeviceIds: devIds,
      biometricUserId: employee.biometricUserId || '',
      biometricConsentGiven: Boolean(employee.biometricConsentGranted || employee.biometricUserId),
    };
  }

  const initialBranch =
    (defaultBranchId && defaultBranchId !== 'ALL' ? String(defaultBranchId) : '') ||
    String(branches[0]?._id || '');

  return {
    fullName: '',
    employeeId: '',
    gender: '',
    dateOfBirth: '',
    phone: '',
    email: '',
    address: '',
    department: '',
    designation: '',
    branchId: initialBranch,
    joiningDate: todayIso(),
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    exitDate: '',
    biometricConfigMode: 'CONFIGURE_LATER',
    assignedDeviceIds: [],
    biometricUserId: '',
    biometricConsentGiven: false,
  };
};

export default function EmployeeFormModal({
  isOpen,
  mode = 'create',
  employee = null,
  branches = [],
  devices = [],
  defaultBranchId = '',
  onClose,
  onSuccess,
}) {
  const [form, setForm] = useState(() =>
    buildInitialForm({ mode, employee, branches, defaultBranchId })
  );
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);

  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [removePhoto, setRemovePhoto] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [duplicateMatches, setDuplicateMatches] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const photoInputRef = useRef(null);
  const nameInputRef = useRef(null);
  const submittingRef = useRef(false);

  // Lock background scroll while modal is open
  useEffect(() => {
    if (!isOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  // Initialize form & load tenant-specific options
  useEffect(() => {
    if (!isOpen) return;
    const initial = buildInitialForm({ mode, employee, branches, defaultBranchId });
    setForm(initial);
    setInitialSnapshot(JSON.stringify(initial));
    setPhotoFile(null);
    setPhotoError('');
    setRemovePhoto(false);
    setFieldErrors({});
    setFormError('');
    setDuplicateMatches([]);
    setConfirmDiscardOpen(false);
    submittingRef.current = false;

    employeeService
      .getFormOptions()
      .then((res) => {
        if (Array.isArray(res?.departments)) setDepartments(res.departments);
        if (Array.isArray(res?.designations)) setDesignations(res.designations);
        if (mode === 'create' && res?.nextEmployeeId) {
          setForm((prev) => {
            const updated = { ...prev, employeeId: prev.employeeId || res.nextEmployeeId };
            setInitialSnapshot(JSON.stringify(updated));
            return updated;
          });
        }
      })
      .catch(() => {
        if (mode === 'create') {
          employeeService
            .getNextEmployeeId()
            .then((res) => {
              if (res?.nextEmployeeId) {
                setForm((prev) => {
                  const updated = { ...prev, employeeId: prev.employeeId || res.nextEmployeeId };
                  setInitialSnapshot(JSON.stringify(updated));
                  return updated;
                });
              }
            })
            .catch(() => {});
        }
      });

    setTimeout(() => {
      nameInputRef.current?.focus();
    }, 40);
  }, [isOpen, mode, employee, defaultBranchId, branches]);

  // Photo object URL lifecycle
  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  // Debounced duplicate check on phone / email
  useEffect(() => {
    if (!isOpen) return undefined;
    const phoneDigits = String(form.phone || '').replace(/\D/g, '');
    const emailClean = String(form.email || '').trim();
    if (phoneDigits.length < 7 && !emailClean) {
      setDuplicateMatches([]);
      return undefined;
    }
    const timer = setTimeout(() => {
      employeeService
        .checkDuplicate({
          phone: form.phone,
          email: form.email,
          excludeEmployeeId: mode === 'edit' ? employee?._id : undefined,
        })
        .then((res) => {
          setDuplicateMatches(res?.matches || []);
        })
        .catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [isOpen, form.phone, form.email, mode, employee]);

  const isDirty = useMemo(() => {
    if (!isOpen) return false;
    return JSON.stringify(form) !== initialSnapshot || Boolean(photoFile) || removePhoto;
  }, [isOpen, form, initialSnapshot, photoFile, removePhoto]);

  const requestClose = useCallback(() => {
    if (submitting) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose?.();
    }
  }, [submitting, isDirty, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmDiscardOpen) {
          setConfirmDiscardOpen(false);
        } else {
          requestClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, confirmDiscardOpen, requestClose]);

  if (!isOpen) return null;

  const branchDevices = devices.filter(
    (d) =>
      d.isActive !== false &&
      d.status !== 'DISABLED' &&
      (!form.branchId || String(d.branchId?._id || d.branchId) === String(form.branchId))
  );

  const effectivePhotoUrl =
    photoPreviewUrl || (mode === 'edit' && !removePhoto ? resolveMediaUrl(employee?.profilePhoto) : '');
  const hasPhoto = Boolean(effectivePhotoUrl);
  const showExitDate = EXIT_REQUIRED_STATUSES.includes(form.employmentStatus);

  const handleFieldChange = (key, value) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'branchId') {
        const validIds = devices
          .filter((d) => String(d.branchId?._id || d.branchId) === String(value))
          .map((d) => String(d._id));
        next.assignedDeviceIds = prev.assignedDeviceIds.filter((id) => validIds.includes(id));
      }
      if (key === 'employmentStatus' && !EXIT_REQUIRED_STATUSES.includes(value)) {
        next.exitDate = '';
      }
      return next;
    });
  };

  const handleToggleDevice = (deviceId) => {
    setFieldErrors((prev) => {
      if (!prev.assignedDeviceIds) return prev;
      const next = { ...prev };
      delete next.assignedDeviceIds;
      return next;
    });
    setForm((prev) => {
      const exists = prev.assignedDeviceIds.includes(deviceId);
      const nextIds = exists
        ? prev.assignedDeviceIds.filter((id) => id !== deviceId)
        : [...prev.assignedDeviceIds, deviceId];
      return { ...prev, assignedDeviceIds: nextIds };
    });
  };

  const handlePhotoSelect = (e) => {
    setPhotoError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_PHOTO_TYPES.includes(String(file.type || '').toLowerCase())) {
      setPhotoError('Unsupported format. Please select a JPG, PNG, or WEBP image.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('Image exceeds the 5 MB size limit.');
      e.target.value = '';
      return;
    }
    setPhotoFile(file);
    setRemovePhoto(false);
    e.target.value = '';
  };

  const handlePhotoRemove = () => {
    setPhotoError('');
    setPhotoFile(null);
    setRemovePhoto(true);
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  const validate = () => {
    const errs = {};
    const fullName = form.fullName.trim();
    const phone = form.phone.trim();
    const email = form.email.trim();
    const phoneDigits = phone.replace(/\D/g, '');

    if (!fullName || fullName.length < 2) {
      errs.fullName = 'Full name must be at least 2 characters.';
    }
    if (!phone) {
      errs.phone = 'Phone number is required.';
    } else if (phoneDigits.length < 7 || phoneDigits.length > 15 || !/^[+\d\s()-]{7,25}$/.test(phone)) {
      errs.phone = 'Enter a valid phone number (7–15 digits).';
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errs.email = 'Enter a valid email address.';
    }
    if (form.dateOfBirth) {
      const dob = new Date(form.dateOfBirth);
      const now = new Date();
      if (Number.isNaN(dob.getTime()) || dob > now) {
        errs.dateOfBirth = 'Date of birth cannot be in the future.';
      }
    }
    if (!form.branchId) {
      errs.branchId = 'Branch is required.';
    }
    if (!form.department.trim()) {
      errs.department = 'Department is required.';
    }
    if (!form.designation.trim()) {
      errs.designation = 'Designation is required.';
    }
    if (!form.joiningDate) {
      errs.joiningDate = 'Joining date is required.';
    }
    if (showExitDate && form.exitDate && form.joiningDate && form.exitDate < form.joiningDate) {
      errs.exitDate = 'Exit date cannot be earlier than joining date.';
    }

    if (form.biometricConfigMode !== 'CONFIGURE_LATER') {
      if (form.assignedDeviceIds.length === 0) {
        errs.assignedDeviceIds = 'Select at least one biometric device for this branch.';
      }
      if (form.biometricConfigMode === 'LINK_EXISTING' && !form.biometricUserId.trim()) {
        errs.biometricUserId = 'Enter or select the existing machine PIN on the device.';
      }
      if (form.biometricUserId.trim() && !/^[A-Za-z0-9_-]{1,32}$/.test(form.biometricUserId.trim())) {
        errs.biometricUserId = 'Machine PIN must be 1–32 characters (letters, numbers, _ or -).';
      }
      if (!form.biometricConsentGiven) {
        errs.biometricConsentGiven = 'Confirm biometric authorization before configuring device access.';
      }
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setFormError('');

    if (!validate()) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('fullName', form.fullName.trim());
      if (mode === 'create' && form.employeeId) {
        // Backend generates ID safely if empty; pass previewed/read-only ID only in edit or omit to let backend allocate atomically
      }
      fd.append('gender', form.gender || '');
      fd.append('dateOfBirth', form.dateOfBirth || '');
      fd.append('phone', form.phone.trim());
      fd.append('email', form.email.trim().toLowerCase());
      fd.append('address', form.address.trim());
      fd.append('branchId', form.branchId);
      fd.append('department', form.department.trim());
      fd.append('designation', form.designation.trim());
      fd.append('joiningDate', form.joiningDate);
      fd.append('employmentType', form.employmentType);
      fd.append('employmentStatus', form.employmentStatus);
      fd.append('exitDate', showExitDate ? form.exitDate || '' : '');

      fd.append('biometricConfigMode', form.biometricConfigMode);
      if (form.biometricConfigMode !== 'CONFIGURE_LATER') {
        fd.append('assignedDeviceId', form.assignedDeviceIds[0] || '');
        fd.append('assignedDeviceIds', form.assignedDeviceIds.join(','));
        fd.append('biometricUserId', form.biometricUserId.trim());
        fd.append('biometricConsentGiven', String(Boolean(form.biometricConsentGiven)));
      } else {
        fd.append('assignedDeviceId', '');
        fd.append('assignedDeviceIds', '');
        fd.append('biometricUserId', '');
      }

      if (photoFile) {
        fd.append('photo', photoFile);
      } else if (removePhoto) {
        fd.append('removePhoto', 'true');
      }

      const res =
        mode === 'edit' && employee
          ? await employeeService.updateEmployee(employee._id, fd)
          : await employeeService.createEmployee(fd);

      const savedEmployee = res?.employee || res;
      const msg = res?.biometricWarning
        ? `${res.message} (${res.biometricWarning})`
        : res?.message;

      onSuccess?.(savedEmployee, msg);
      onClose?.();
    } catch (err) {
      setFormError(err.message || 'Failed to save employee. Please check your entries and try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="employee-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="w-full max-w-[880px] max-h-[90vh] bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-[8px] shadow-2xl flex flex-col overflow-hidden">
        {/* FIXED HEADER */}
        <div className="px-5 sm:px-6 py-4 bg-[var(--bg-elevated)] border-b border-[var(--border-secondary)] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="employee-modal-title" className="text-base sm:text-lg font-semibold text-[var(--text-primary)] truncate">
              {mode === 'edit' ? `Edit employee — ${employee?.employeeId || ''}` : 'Add new employee'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Enter personal details, employment assignment, and optional biometric access.
            </p>
          </div>

          <button
            type="button"
            onClick={requestClose}
            aria-label="Close modal"
            className="p-2 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* SINGLE SCROLLABLE CONTENT AREA */}
        <form id="employee-form" onSubmit={handleSubmit} noValidate className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6 bg-[var(--bg-card)]">
          {formError && (
            <div className="p-3.5 rounded-[6px] bg-red-500/10 border border-red-500/35 text-xs text-red-500 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {duplicateMatches.length > 0 && (
            <div className="p-3.5 rounded-[6px] bg-amber-500/10 border border-amber-500/35 text-xs text-amber-600 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-medium block">Potential duplicate employee detected</span>
                <span className="opacity-90">
                  Matches existing record:{' '}
                  {duplicateMatches
                    .map((m) => `${m.fullName} (${m.employeeId}, ${m.phone})`)
                    .join('; ')}
                </span>
              </div>
            </div>
          )}

          {/* PERSONAL INFORMATION */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-[var(--accent-primary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Personal information</h3>
            </div>

            {/* Compact photo row */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-2">
              <div className="relative shrink-0 self-start sm:self-center">
                <TrainerAvatar
                  src={effectivePhotoUrl}
                  name={form.fullName || 'Employee'}
                  size="md"
                  rounded="rounded-[8px]"
                  lazy={false}
                />
                {!hasPhoto && (
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)] flex items-center justify-center">
                    <Camera className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={handlePhotoSelect}
                    disabled={submitting}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    {hasPhoto ? 'Replace photo' : 'Upload photo'}
                  </button>

                  {hasPhoto && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handlePhotoRemove}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-red-500/10 hover:bg-red-500/15 border border-red-500/30 text-xs font-medium text-red-500 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}

                  <span className="text-[11px] text-[var(--text-muted)]">
                    Optional • JPG, PNG or WEBP up to 5 MB
                  </span>
                </div>

                {photoFile && (
                  <p className="text-[11px] text-emerald-500 truncate">
                    Selected: {photoFile.name} ({Math.max(1, Math.round(photoFile.size / 1024))} KB)
                  </p>
                )}
                {photoError && <p className="text-xs text-red-500">{photoError}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="emp-fullName" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Full name <span className="text-[var(--accent-primary)]">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="emp-fullName"
                  type="text"
                  value={form.fullName}
                  onChange={(e) => handleFieldChange('fullName', e.target.value)}
                  placeholder="e.g. Nataraj Kumar"
                  className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                    fieldErrors.fullName ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                  }`}
                />
                {fieldErrors.fullName && <p className="mt-1 text-xs text-red-500">{fieldErrors.fullName}</p>}
              </div>

              <div>
                <label htmlFor="emp-id" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Employee ID
                </label>
                <div className="relative">
                  <input
                    id="emp-id"
                    type="text"
                    readOnly
                    value={form.employeeId || 'Generating...'}
                    className="w-full h-10 px-3 pr-24 rounded-[6px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] font-mono text-sm text-[var(--text-secondary)] cursor-default focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[var(--bg-card)] border border-[var(--border-primary)] text-[10px] font-medium text-[var(--text-muted)]">
                    <Lock className="w-2.5 h-2.5" />
                    {mode === 'edit' ? 'Locked' : 'Auto'}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="emp-phone" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Phone number <span className="text-[var(--accent-primary)]">*</span>
                </label>
                <input
                  id="emp-phone"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => handleFieldChange('phone', e.target.value)}
                  placeholder="+91 98765 43210"
                  className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                    fieldErrors.phone ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                  }`}
                />
                {fieldErrors.phone && <p className="mt-1 text-xs text-red-500">{fieldErrors.phone}</p>}
              </div>

              <div>
                <label htmlFor="emp-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Email address
                </label>
                <input
                  id="emp-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => handleFieldChange('email', e.target.value)}
                  placeholder="employee@gym.in"
                  className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                    fieldErrors.email ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                  }`}
                />
                {fieldErrors.email && <p className="mt-1 text-xs text-red-500">{fieldErrors.email}</p>}
              </div>

              <div>
                <label htmlFor="emp-gender" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Gender
                </label>
                <select
                  id="emp-gender"
                  value={form.gender}
                  onChange={(e) => handleFieldChange('gender', e.target.value)}
                  className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[#F24B3D]/45"
                >
                  <option value="">Select gender</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                  <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
                </select>
              </div>

              <div>
                <label htmlFor="emp-dob" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Date of birth
                </label>
                <input
                  id="emp-dob"
                  type="date"
                  max={todayIso()}
                  value={form.dateOfBirth}
                  onChange={(e) => handleFieldChange('dateOfBirth', e.target.value)}
                  className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                    fieldErrors.dateOfBirth ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                  }`}
                />
                {fieldErrors.dateOfBirth && <p className="mt-1 text-xs text-red-500">{fieldErrors.dateOfBirth}</p>}
              </div>
            </div>

            <div>
              <label htmlFor="emp-address" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Residential address
              </label>
              <textarea
                id="emp-address"
                rows={2}
                value={form.address}
                onChange={(e) => handleFieldChange('address', e.target.value)}
                placeholder="Street, city, postal code"
                className="w-full px-3 py-2 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[#F24B3D]/45"
              />
            </div>
          </section>

          {/* EMPLOYMENT INFORMATION */}
          <section className="pt-5 border-t border-[var(--border-secondary)] space-y-4">
            <div className="flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[var(--accent-primary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Employment information</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="emp-branch" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Branch <span className="text-[var(--accent-primary)]">*</span>
                </label>
                <select
                  id="emp-branch"
                  value={form.branchId}
                  onChange={(e) => handleFieldChange('branchId', e.target.value)}
                  className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                    fieldErrors.branchId ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                  }`}
                >
                  <option value="">Select branch</option>
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.city || b.name} {b.code ? `(${b.code})` : ''}
                    </option>
                  ))}
                </select>
                {fieldErrors.branchId && <p className="mt-1 text-xs text-red-500">{fieldErrors.branchId}</p>}
              </div>

              <div>
                <label htmlFor="emp-joiningDate" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Joining date <span className="text-[var(--accent-primary)]">*</span>
                </label>
                <input
                  id="emp-joiningDate"
                  type="date"
                  value={form.joiningDate}
                  onChange={(e) => handleFieldChange('joiningDate', e.target.value)}
                  className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                    fieldErrors.joiningDate ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                  }`}
                />
                {fieldErrors.joiningDate && <p className="mt-1 text-xs text-red-500">{fieldErrors.joiningDate}</p>}
              </div>

              <SearchableCreatableSelect
                id="emp-department"
                label="Department"
                required
                value={form.department}
                options={departments}
                placeholder="Select or create department"
                error={fieldErrors.department}
                disabled={submitting}
                onChange={(val) => handleFieldChange('department', val)}
              />

              <SearchableCreatableSelect
                id="emp-designation"
                label="Designation"
                required
                value={form.designation}
                options={designations}
                placeholder="Select or create designation"
                error={fieldErrors.designation}
                disabled={submitting}
                onChange={(val) => handleFieldChange('designation', val)}
              />

              <div>
                <label htmlFor="emp-type" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Employment type
                </label>
                <select
                  id="emp-type"
                  value={form.employmentType}
                  onChange={(e) => handleFieldChange('employmentType', e.target.value)}
                  className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[#F24B3D]/45"
                >
                  {EMPLOYMENT_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                  {form.employmentType === 'OTHER' && <option value="OTHER">Other</option>}
                </select>
              </div>

              <div>
                <label htmlFor="emp-status" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Employment status
                </label>
                <select
                  id="emp-status"
                  value={form.employmentStatus}
                  onChange={(e) => handleFieldChange('employmentStatus', e.target.value)}
                  className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[#F24B3D]/45"
                >
                  {EMPLOYMENT_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {showExitDate && (
                <div>
                  <label htmlFor="emp-exitDate" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Exit date
                  </label>
                  <input
                    id="emp-exitDate"
                    type="date"
                    min={form.joiningDate || undefined}
                    value={form.exitDate}
                    onChange={(e) => handleFieldChange('exitDate', e.target.value)}
                    className={`w-full h-10 px-3 rounded-[6px] bg-[var(--bg-secondary)] border text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#F24B3D]/45 ${
                      fieldErrors.exitDate ? 'border-red-500/70' : 'border-[var(--border-primary)] focus:border-[var(--accent-primary)]'
                    }`}
                  />
                  {fieldErrors.exitDate && <p className="mt-1 text-xs text-red-500">{fieldErrors.exitDate}</p>}
                </div>
              )}
            </div>
          </section>

          {/* BIOMETRIC ACCESS */}
          <EmployeeBiometricFormSection
            mode={mode}
            employee={employee}
            branchDevices={branchDevices}
            configMode={form.biometricConfigMode}
            assignedDeviceIds={form.assignedDeviceIds}
            biometricUserId={form.biometricUserId}
            biometricConsentGiven={form.biometricConsentGiven}
            errors={fieldErrors}
            disabled={submitting}
            onChangeMode={(nextMode) => handleFieldChange('biometricConfigMode', nextMode)}
            onToggleDevice={handleToggleDevice}
            onChangePin={(pin) => handleFieldChange('biometricUserId', pin)}
            onChangeConsent={(checked) => handleFieldChange('biometricConsentGiven', checked)}
          />
        </form>

        {/* FIXED FOOTER */}
        <div className="px-5 sm:px-6 py-4 bg-[var(--bg-elevated)] border-t border-[var(--border-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-[var(--text-muted)]">
            Fields marked with <span className="text-[var(--accent-primary)]">*</span> are required
          </span>
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={requestClose}
              disabled={submitting}
              className="h-10 px-4 rounded-[6px] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-sm font-medium text-[var(--text-secondary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="employee-form"
              disabled={submitting}
              className="h-10 px-5 rounded-[6px] bg-[#D62E1F] hover:bg-[#BD2417] text-sm font-medium text-white inline-flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]/45 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {submitting ? 'Saving...' : mode === 'edit' ? 'Save changes' : 'Create employee'}
            </button>
          </div>
        </div>
      </div>

      {/* UNSAVED CHANGES CONFIRMATION */}
      {confirmDiscardOpen && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-[8px] p-5 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">Discard unsaved changes?</h4>
              <p className="text-xs text-[var(--text-muted)]">
                You have unsaved changes in this employee form. Closing now will discard them.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="h-9 px-3.5 rounded-[6px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)]"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose?.();
                }}
                className="h-9 px-3.5 rounded-[6px] bg-[#D62E1F] hover:bg-[#BD2417] text-xs font-medium text-white"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
