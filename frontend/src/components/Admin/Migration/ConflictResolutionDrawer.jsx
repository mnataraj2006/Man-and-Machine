import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  UserPlus,
  GitMerge,
  PencilLine,
  KeyRound,
  RotateCcw,
  Fingerprint,
  Ban,
  Undo2,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { migrationService } from '../../../services/migrationService';

const OPTION_META = {
  CREATE_NEW: {
    label: 'Import as New Record',
    shortDesc: 'Create a separate GymOS profile and preserve valid imported identifiers without modifying the existing record.',
    icon: UserPlus,
  },
  MERGE_EXISTING: {
    label: 'Merge with Existing',
    shortDesc: 'Use only when both records represent the same person. Choose which field values to retain.',
    icon: GitMerge,
  },
  UPDATE_EXISTING: {
    label: 'Update Existing Fields',
    shortDesc: 'Update selected fields on the existing record without creating a duplicate profile.',
    icon: PencilLine,
  },
  LINK_EXISTING: {
    label: 'Link to Existing',
    shortDesc: 'Keep the existing GymOS record intact and associate this row’s membership/history with it.',
    icon: CheckCircle2,
  },
  RESOLVE_IDENTIFIER: {
    label: 'Manually Resolve ID or PIN',
    shortDesc: 'Assign a validated, unique GymOS ID or Biometric PIN before importing.',
    icon: KeyRound,
  },
  RESTORE_ARCHIVED: {
    label: 'Restore Deleted Record',
    shortDesc: 'Restore the soft-deleted profile and preserve its historical records.',
    icon: RotateCcw,
  },
  EDIT_RECORD: {
    label: 'Edit Incoming Record',
    shortDesc: 'Fix invalid or incorrect values directly in this migration preview without editing the Excel file.',
    icon: PencilLine,
  },
  ASSOCIATE_DEVICE_USER: {
    label: 'Associate Existing Device User',
    shortDesc: 'Link to the existing biometric device user while preserving fingerprint and face templates.',
    icon: Fingerprint,
  },
  SKIP: {
    label: 'Skip Record',
    shortDesc: 'Exclude this row from import without affecting other valid records.',
    icon: Ban,
  },
};

const MATCH_LABELS = {
  SHARED_CONTACT_MATCH: { label: 'Shared Phone / Contact', cls: 'bg-amber-500/15 text-[var(--warning)] border-amber-500/30' },
  MANUAL_REVIEW: { label: 'Possible Existing Match', cls: 'bg-amber-500/15 text-[var(--warning)] border-amber-500/30' },
  EXISTING_CONFLICT: { label: 'ID Conflict', cls: 'bg-rose-500/15 text-[var(--danger)] border-rose-500/30' },
  PIN_CONFLICT: { label: 'Biometric PIN Conflict', cls: 'bg-rose-500/15 text-[var(--danger)] border-rose-500/30' },
  DEVICE_CONFLICT: { label: 'Device Conflict', cls: 'bg-rose-500/15 text-[var(--danger)] border-rose-500/30' },
  DEVICE_PIN_INCOMPATIBLE: { label: 'Device PIN Incompatible', cls: 'bg-rose-500/15 text-[var(--danger)] border-rose-500/30' },
  DEVICE_PIN_ALREADY_EXISTS: { label: 'Existing Device User', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  PIN_ASSIGNED_TO_ACTIVE_MEMBER: { label: 'Member PIN Collision', cls: 'bg-rose-500/15 text-[var(--danger)] border-rose-500/30' },
  PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE: { label: 'Employee PIN Collision', cls: 'bg-rose-500/15 text-[var(--danger)] border-rose-500/30' },
  STALE_DEVICE_ASSOCIATION: { label: 'Pending Device Cleanup', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  UNMATCHED_BIOMETRIC: { label: 'Existing Device User', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  EXISTING_DEVICE_USER_MATCH: { label: 'Existing Device User', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  ARCHIVED_MATCH: { label: 'Deleted Record Match', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  PLAN_CONFLICT: { label: 'Membership Plan Conflict', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  SUGGESTED_MATCH: { label: 'Suggested Match', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  VERIFIED_MATCH: { label: 'Existing Member Match', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  NEW_MEMBER: { label: 'New Record', cls: 'bg-emerald-500/15 text-[var(--success)] border-emerald-500/30' },
};

const fmtDate = (val) => {
  if (!val) return '—';
  const dt = new Date(val);
  return Number.isNaN(dt.getTime()) ? String(val) : dt.toLocaleDateString();
};

export default function ConflictResolutionDrawer({
  open,
  sessionId,
  recordId,
  onClose,
  onNavigate,
  onResolved,
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);

  const [selectedAction, setSelectedAction] = useState('');
  const [resolutionNote, setResolutionNote] = useState('');
  const [mergeChoices, setMergeChoices] = useState({});
  const [editFields, setEditFields] = useState({});
  const [customId, setCustomId] = useState('');
  const [customPin, setCustomPin] = useState('');
  const [idValidation, setIdValidation] = useState(null);
  const [validatingId, setValidatingId] = useState(false);
  const [deviceConfirmed, setDeviceConfirmed] = useState(false);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!open || !sessionId || !recordId) return;
    setLoading(true);
    setError('');
    setIdValidation(null);
    setDeviceConfirmed(false);
    setRestoreConfirmed(false);
    try {
      const res = await migrationService.getConflictDetail(sessionId, recordId);
      setDetail(res);
      const rec = res.record || {};
      const opts = res.applicableOptions || [];
      const currentAction = rec.resolutionAction && rec.resolutionAction !== 'PENDING' ? rec.resolutionAction : '';
      const defaultAction =
        currentAction && opts.includes(currentAction)
          ? currentAction
          : opts[0] || 'SKIP';
      setSelectedAction(defaultAction);
      setResolutionNote(rec.resolutionNote || '');

      const inc = res.incomingRecord || {};
      setCustomId(inc.proposedGymosId || inc.originalId || '');
      setCustomPin(inc.biometricPin || '');
      setEditFields({
        fullName: inc.name || '',
        phone: inc.phone || '',
        email: inc.email || '',
        legacyMemberId: rec.category === 'EMPLOYEES' ? '' : (inc.originalId || ''),
        legacyEmployeeId: rec.category === 'EMPLOYEES' ? (inc.originalId || '') : '',
        biometricPin: inc.biometricPin || '',
        planName: inc.planName || '',
        startDate: inc.startDate ? String(inc.startDate).slice(0, 10) : '',
        expiryDate: inc.expiryDate ? String(inc.expiryDate).slice(0, 10) : '',
      });

      const initialChoices = {};
      for (const cmp of res.fieldComparisons || []) {
        initialChoices[cmp.key] = cmp.existing ? 'EXISTING' : 'INCOMING';
      }
      setMergeChoices(rec.mergeChoices || initialChoices);
    } catch (err) {
      setError(err.message || 'Failed to load conflict details.');
    } finally {
      setLoading(false);
    }
  }, [open, sessionId, recordId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleValidateIdentifier = async () => {
    setValidatingId(true);
    setIdValidation(null);
    setError('');
    try {
      const res = await migrationService.validateConflictIdentifier(sessionId, recordId, {
        gymosMemberId: customId,
        biometricPin: customPin,
      });
      setIdValidation(res);
    } catch (err) {
      setError(err.message || 'Validation failed.');
    } finally {
      setValidatingId(false);
    }
  };

  const handleSave = async (advanceToNext = false) => {
    if (!selectedAction) return;
    if (selectedAction === 'RESTORE_ARCHIVED' && !restoreConfirmed) {
      setError('Please confirm that you want to restore the deleted record.');
      return;
    }
    if (selectedAction === 'ASSOCIATE_DEVICE_USER' && !deviceConfirmed) {
      setError('Please confirm that this existing biometric device user belongs to the incoming person.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        action: selectedAction,
        resolutionNote,
      };
      if (detail?.existingRecord?._id && ['MERGE_EXISTING', 'UPDATE_EXISTING', 'LINK_EXISTING', 'RESTORE_ARCHIVED'].includes(selectedAction)) {
        if (detail.existingRecord.recordType === 'EMPLOYEE') {
          payload.targetEmployeeId = detail.existingRecord._id;
        } else {
          payload.targetClientProfileId = detail.existingRecord._id;
        }
      }
      if (selectedAction === 'MERGE_EXISTING' || selectedAction === 'UPDATE_EXISTING') {
        payload.mergeChoices = mergeChoices;
      }
      if (selectedAction === 'RESOLVE_IDENTIFIER') {
        payload.resolvedIdentifiers = {
          gymosMemberId: customId.trim(),
          biometricPin: customPin.trim(),
        };
      }
      if (selectedAction === 'EDIT_RECORD') {
        const cleaned = { ...editFields };
        if (detail?.record?.category === 'EMPLOYEES') {
          delete cleaned.legacyMemberId;
          delete cleaned.planName;
        } else {
          delete cleaned.legacyEmployeeId;
        }
        payload.correctedData = cleaned;
      }
      if (selectedAction === 'ASSOCIATE_DEVICE_USER') {
        payload.deviceConfirmed = true;
      }

      await migrationService.resolveConflict(sessionId, recordId, payload);
      const nextId = detail?.navigation?.nextId || null;
      await onResolved?.({ recordId, action: selectedAction, nextId: advanceToNext ? nextId : null });
      if (advanceToNext && nextId) {
        onNavigate?.(nextId);
      } else {
        onClose?.();
      }
    } catch (err) {
      setError(err.message || 'Could not save resolution.');
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async () => {
    setSaving(true);
    setError('');
    try {
      await migrationService.undoConflictResolution(sessionId, recordId);
      await onResolved?.({ recordId, action: 'PENDING', undone: true });
      await loadDetail();
    } catch (err) {
      setError(err.message || 'Could not undo resolution.');
    } finally {
      setSaving(false);
    }
  };

  const hasUnsavedChanges = Boolean(
    resolutionNote.trim() ||
    customId.trim() ||
    customPin.trim() ||
    Object.keys(mergeChoices || {}).length > 0 ||
    Object.keys(editFields || {}).length > 0
  );

  const handleSafeClose = useCallback(() => {
    if (hasUnsavedChanges && !saving) {
      const ok = window.confirm('Discard unsaved conflict resolution changes?');
      if (!ok) return;
    }
    onClose?.();
  }, [hasUnsavedChanges, saving, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') handleSafeClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleSafeClose]);

  if (!open) return null;

  const rec = detail?.record;
  const inc = detail?.incomingRecord;
  const ex = detail?.existingRecord;
  const nav = detail?.navigation || {};
  const isEmployee = rec?.category === 'EMPLOYEES';
  const matchMeta = MATCH_LABELS[rec?.originalMatchStatus || rec?.matchStatus] || {
    label: rec?.validationStatus === 'INVALID' ? 'Invalid Record' : rec?.validationStatus === 'DUPLICATE' ? 'Duplicate Record' : 'Needs Review',
    cls: 'bg-amber-500/15 text-[var(--warning)] border-amber-500/30',
  };
  const evidenceText = [
    ...(rec?.validationErrors || []),
    ...(rec?.matchEvidence || []),
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]" role="dialog" aria-modal="true" aria-label="Conflict Resolution">
      <div className="relative w-full max-w-3xl h-full bg-[var(--bg-secondary)] border-l border-[var(--border-primary)] shadow-2xl flex flex-col text-[var(--text-primary)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--border-primary)] bg-[var(--bg-card)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold tracking-tight">Resolve Conflict</h2>
              {rec && (
                <>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${matchMeta.cls}`}>
                    {matchMeta.label}
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text-muted)]">Row #{rec.rowNumber}</span>
                </>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {nav.remainingConflicts > 0
                ? `${nav.remainingConflicts} unresolved conflict${nav.remainingConflicts === 1 ? '' : 's'} remaining`
                : 'No other unresolved conflicts in this view'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!nav.prevId || loading}
              onClick={() => nav.prevId && onNavigate?.(nav.prevId)}
              title="Previous Conflict"
              aria-label="Previous Conflict"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={!nav.nextId || loading}
              onClick={() => nav.nextId && onNavigate?.(nav.nextId)}
              title="Next Conflict"
              aria-label="Next Conflict"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleSafeClose}
              aria-label="Close drawer"
              className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-[var(--text-muted)] gap-2">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-xs">Loading conflict comparison…</span>
            </div>
          ) : error && !detail ? (
            <div className="p-3 rounded border border-rose-500/30 bg-rose-500/10 text-[var(--danger)] text-xs">{error}</div>
          ) : detail && (
            <>
              {/* Explanation Banner */}
              <div className="p-3.5 rounded-lg border border-[var(--banner-warning-border)] bg-[var(--banner-warning-bg)] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-[var(--banner-warning-text)]">Why this record needs review</div>
                  {evidenceText.length > 0 ? (
                    evidenceText.map((line, idx) => (
                      <div key={idx} className="text-[var(--banner-warning-text)] leading-relaxed">{line}</div>
                    ))
                  ) : (
                    <div className="text-[var(--banner-warning-text)]">Review the details below and select an appropriate resolution action.</div>
                  )}
                  {rec?.matchStatus === 'SHARED_CONTACT_MATCH' && (
                    <div className="pt-1 text-[11px] text-[var(--text-secondary)]">
                      <strong>Shared phone ≠ duplicate person.</strong> Two family members may share a phone number. Only merge if they are the same individual.
                    </div>
                  )}
                </div>
              </div>

              {/* Side-by-side Comparison */}
              <div className="border border-[var(--border-primary)] rounded-lg overflow-hidden">
                <div className="grid grid-cols-12 bg-[var(--bg-card)] border-b border-[var(--border-primary)] px-3 py-2 text-[11px] font-mono uppercase text-[var(--text-muted)]">
                  <div className="col-span-3">Field</div>
                  <div className="col-span-4">Incoming (Row #{inc?.rowNumber})</div>
                  <div className="col-span-4">{ex ? `Existing GymOS (${ex.gymosId || 'Record'})` : 'Existing GymOS Record'}</div>
                  <div className="col-span-1 text-right">Status</div>
                </div>
                <div className="divide-y divide-[#2A2A32] text-xs">
                  {(detail.fieldComparisons || []).map((cmp) => {
                    const rowCls =
                      cmp.state === 'CONFLICT'
                        ? 'bg-rose-500/5'
                        : cmp.state === 'MATCH'
                          ? 'bg-emerald-500/5'
                          : '';
                    return (
                      <div key={cmp.key} className={`grid grid-cols-12 items-center px-3 py-2 gap-2 ${rowCls}`}>
                        <div className="col-span-3 text-[var(--text-muted)] font-medium break-words">{cmp.label}</div>
                        <div className={`col-span-4 font-mono break-words whitespace-normal ${cmp.state === 'CONFLICT' ? 'text-[var(--warning)] font-semibold' : 'text-[var(--text-primary)]'}`} title={cmp.incoming}>
                          {cmp.incoming || '—'}
                        </div>
                        <div className={`col-span-4 font-mono break-words whitespace-normal ${cmp.state === 'CONFLICT' ? 'text-[var(--danger)] font-semibold' : 'text-[var(--text-secondary)]'}`} title={cmp.existing}>
                          {ex ? (cmp.existing || '—') : 'No match'}
                        </div>
                        <div className="col-span-1 text-right">
                          {cmp.state === 'MATCH' && <span className="text-[10px] font-semibold text-emerald-400">Same</span>}
                          {cmp.state === 'CONFLICT' && <span className="text-[10px] font-semibold text-rose-400">Diff</span>}
                          {cmp.state === 'INCOMING_ONLY' && <span className="text-[10px] text-sky-400">New</span>}
                        </div>
                      </div>
                    );
                  })}
                  {!isEmployee && (
                    <div className="grid grid-cols-12 items-center px-3 py-2 gap-2 bg-[var(--bg-elevated)]">
                      <div className="col-span-3 text-[var(--text-muted)] font-medium">Dates</div>
                      <div className="col-span-4 font-mono text-[11px]">{fmtDate(inc?.startDate)} → {fmtDate(inc?.expiryDate)}</div>
                      <div className="col-span-4 font-mono text-[11px] text-[var(--text-secondary)]">
                        {ex ? `${fmtDate(ex.startDate)} → ${fmtDate(ex.expiryDate)}` : '—'}
                      </div>
                      <div className="col-span-1" />
                    </div>
                  )}
                  {ex && (
                    <div className="grid grid-cols-12 items-center px-3 py-2 gap-2 bg-[var(--bg-elevated)]">
                      <div className="col-span-3 text-[var(--text-muted)] font-medium">Status / Devices</div>
                      <div className="col-span-4 font-mono text-[11px]">Proposed ID: {inc?.proposedGymosId || 'Auto-Seq'}</div>
                      <div className="col-span-4 text-[11px] text-[var(--text-secondary)]">
                        <div>{ex.membershipStatus || ex.status} · Created {fmtDate(ex.createdAt)}</div>
                        {ex.assignedDevices?.length > 0 && (
                          <div className="text-cyan-300 mt-0.5">
                            Device: {ex.assignedDevices.map((d) => `${d.deviceName} (PIN ${d.biometricPin})`).join(', ')}
                          </div>
                        )}
                        {ex.priorMigrationHistory?.length > 0 && (
                          <div className="text-[var(--text-muted)] mt-0.5">
                            Prior import: {ex.priorMigrationHistory[0].sessionName}
                          </div>
                        )}
                      </div>
                      <div className="col-span-1" />
                    </div>
                  )}
                </div>
              </div>

              {/* Discovered Biometric Device Users */}
              {detail.deviceUserMatches?.length > 0 && (
                <div className="p-3 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-xs space-y-1">
                  <div className="font-semibold text-cyan-200 flex items-center gap-1.5">
                    <Fingerprint className="w-3.5 h-3.5" /> Existing Biometric Device User(s) Detected
                  </div>
                  {detail.deviceUserMatches.map((du, i) => (
                    <div key={i} className="font-mono text-cyan-100">
                      {du.deviceName} ({du.serialNumber || 'Device'}): PIN {du.pin} {du.name ? `— ${du.name}` : '(unnamed)'}
                    </div>
                  ))}
                </div>
              )}

              {/* Resolution Options */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">Select Resolution Action</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(detail.applicableOptions || []).map((optKey) => {
                    const meta = OPTION_META[optKey];
                    if (!meta) return null;
                    const Icon = meta.icon;
                    const active = selectedAction === optKey;
                    return (
                      <button
                        key={optKey}
                        type="button"
                        onClick={() => {
                          setSelectedAction(optKey);
                          setError('');
                        }}
                        className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-white'
                            : 'bg-[var(--bg-card)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--border-primary)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'}`} />
                          <span>{meta.label}</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-1 leading-snug">{meta.shortDesc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Action-Specific Controls */}
              {(selectedAction === 'MERGE_EXISTING' || selectedAction === 'UPDATE_EXISTING') && ex && (
                <div className="p-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] space-y-2">
                  <div className="text-xs font-semibold">
                    {selectedAction === 'MERGE_EXISTING' ? 'Choose which value to retain for each field' : 'Select fields to update on existing record'}
                  </div>
                  <div className="divide-y divide-[#2A2A32] text-xs">
                    {(detail.fieldComparisons || [])
                      .filter((c) => c.incoming || c.existing)
                      .map((c) => (
                        <div key={c.key} className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-[var(--text-muted)] w-32 shrink-0">{c.label}</span>
                          {selectedAction === 'MERGE_EXISTING' ? (
                            <div className="flex items-center gap-3 flex-1">
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="radio"
                                  name={`merge-${c.key}`}
                                  checked={(mergeChoices[c.key] || 'EXISTING') === 'EXISTING'}
                                  onChange={() => setMergeChoices((p) => ({ ...p, [c.key]: 'EXISTING' }))}
                                />
                                <span className="font-mono text-[11px]">Existing: {c.existing || '—'}</span>
                              </label>
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="radio"
                                  name={`merge-${c.key}`}
                                  checked={mergeChoices[c.key] === 'INCOMING'}
                                  onChange={() => setMergeChoices((p) => ({ ...p, [c.key]: 'INCOMING' }))}
                                />
                                <span className="font-mono text-[11px]">Incoming: {c.incoming || '—'}</span>
                              </label>
                            </div>
                          ) : (
                            <label className="flex items-center gap-2 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={mergeChoices[c.key] === 'INCOMING' || mergeChoices[c.key] === true}
                                onChange={(e) => setMergeChoices((p) => ({ ...p, [c.key]: e.target.checked ? 'INCOMING' : 'EXISTING' }))}
                              />
                              <span className="font-mono text-[11px]">
                                {c.existing || '—'} → <strong className="text-emerald-400">{c.incoming || '—'}</strong>
                              </span>
                            </label>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {selectedAction === 'RESOLVE_IDENTIFIER' && (
                <div className="p-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] space-y-2.5">
                  <div className="text-xs font-semibold">Assign Valid, Unique Identifiers</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {!isEmployee && (
                      <div>
                        <label className="block text-[11px] text-[var(--text-muted)] mb-1">GymOS Member ID (Numeric)</label>
                        <input
                          type="text"
                          value={customId}
                          onChange={(e) => {
                            setCustomId(e.target.value);
                            setIdValidation(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs font-mono focus:outline-none focus:border-[var(--accent-primary)]"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Biometric PIN</label>
                      <input
                        type="text"
                        value={customPin}
                        onChange={(e) => {
                          setCustomPin(e.target.value);
                          setIdValidation(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs font-mono focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleValidateIdentifier}
                      disabled={validatingId}
                      className="px-3 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-medium hover:bg-[#2A2A32] cursor-pointer disabled:opacity-50"
                    >
                      {validatingId ? 'Validating…' : 'Validate Availability'}
                    </button>
                    {idValidation && idValidation.valid && (
                      <span className="text-xs text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Available & valid
                      </span>
                    )}
                  </div>
                  {idValidation && !idValidation.valid && (
                    <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-[var(--danger)] space-y-0.5">
                      {(idValidation.issues || []).map((iss, idx) => (
                        <div key={idx}>{iss.message}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {selectedAction === 'EDIT_RECORD' && (
                <div className="p-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] space-y-2.5">
                  <div className="text-xs font-semibold">Edit Incoming Record Values (Does not alter source Excel)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {[
                      { key: 'fullName', label: 'Full Name' },
                      { key: isEmployee ? 'legacyEmployeeId' : 'legacyMemberId', label: isEmployee ? 'Original Employee ID' : 'Original Member ID' },
                      { key: 'biometricPin', label: 'Biometric PIN' },
                      { key: 'phone', label: 'Phone Number' },
                      { key: 'email', label: 'Email' },
                      ...(!isEmployee
                        ? [
                            { key: 'planName', label: 'Membership Plan' },
                            { key: 'startDate', label: 'Start Date', type: 'date' },
                            { key: 'expiryDate', label: 'Expiry Date', type: 'date' },
                          ]
                        : []),
                    ].map((f) => (
                      <div key={f.key}>
                        <label className="block text-[11px] text-[var(--text-muted)] mb-1">{f.label}</label>
                        <input
                          type={f.type || 'text'}
                          value={editFields[f.key] ?? ''}
                          onChange={(e) => setEditFields((p) => ({ ...p, [f.key]: e.target.value }))}
                          className="w-full px-2.5 py-1.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs font-mono focus:outline-none focus:border-[var(--accent-primary)]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedAction === 'RESTORE_ARCHIVED' && (
                <label className="p-3 rounded-lg border border-orange-500/30 bg-orange-500/10 flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreConfirmed}
                    onChange={(e) => setRestoreConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-orange-100">
                    I confirm restoring <strong>{ex?.name}</strong> ({ex?.gymosId}) from Deleted Records and preserving their historical attendance, payments, and memberships.
                  </span>
                </label>
              )}

              {selectedAction === 'ASSOCIATE_DEVICE_USER' && (
                <label className="p-3 rounded-lg border border-cyan-500/30 bg-cyan-500/10 flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deviceConfirmed}
                    onChange={(e) => setDeviceConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-cyan-100">
                    I confirm that biometric PIN <strong>{inc?.biometricPin}</strong> on the selected device belongs to <strong>{inc?.name}</strong>. Existing fingerprint and face templates will be preserved.
                  </span>
                </label>
              )}

              {/* Note / Skip Reason */}
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                  {selectedAction === 'SKIP' ? 'Reason for skipping (included in migration report)' : 'Administrator note (optional)'}
                </label>
                <textarea
                  rows={2}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder={selectedAction === 'SKIP' ? 'e.g., Duplicate row, inactive test record…' : 'Optional audit note…'}
                  className="w-full px-2.5 py-1.5 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-xs focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              {error && (
                <div className="p-2.5 rounded border border-rose-500/30 bg-rose-500/10 text-[var(--danger)] text-xs flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-card)] flex items-center justify-between gap-2 flex-wrap">
          <div>
            {rec?.resolutionAction && rec.resolutionAction !== 'PENDING' && rec.resolvedAt && (
              <button
                type="button"
                onClick={handleUndo}
                disabled={saving}
                className="px-3 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo Resolution
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Return to Preview
            </button>
            <button
              type="button"
              disabled={saving || loading || !detail}
              onClick={() => handleSave(false)}
              className="px-3 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-xs font-medium text-white hover:bg-[#2A2A32] cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Resolution'}
            </button>
            {nav.nextId && (
              <button
                type="button"
                disabled={saving || loading || !detail}
                onClick={() => handleSave(true)}
                className="px-3.5 py-1.5 rounded bg-[#F03B2E] hover:bg-[#D93226] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save & Next Conflict'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
