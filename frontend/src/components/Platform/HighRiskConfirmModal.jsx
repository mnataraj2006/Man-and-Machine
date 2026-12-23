import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

/**
 * Reusable confirmation dialog for HIGH and CRITICAL Platform Owner operations.
 * Supports reversibility notice, required reason, and typed confirmation phrase.
 */
export default function HighRiskConfirmModal({
  isOpen,
  title,
  targetLabel = '',
  affectedCount = null,
  reversible = true,
  consequences = '',
  recoveryInstructions = '',
  requireReason = true,
  confirmPhrase = '',
  confirmLabel = 'Confirm Action',
  submitting = false,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setTyped('');
      setError('');
    }
  }, [isOpen, title]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onCancel?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onCancel]);

  if (!isOpen) return null;

  const phraseMismatch = Boolean(confirmPhrase) && typed.trim() !== confirmPhrase.trim();

  const handleSubmit = (e) => {
    e.preventDefault();
    if (submitting) return;
    if (requireReason && !reason.trim()) {
      setError('Please provide an operator reason for the audit log.');
      return;
    }
    if (phraseMismatch) {
      setError(`Type "${confirmPhrase}" exactly to confirm.`);
      return;
    }
    setError('');
    onConfirm?.({ reason: reason.trim() });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hr-confirm-title"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => !submitting && onCancel?.()}
    >
      <div
        className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className={`w-4 h-4 shrink-0 ${reversible ? 'text-[var(--warning)]' : 'text-[var(--danger)]'}`} />
            <h3 id="hr-confirm-title" className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Cancel"
            disabled={submitting}
            onClick={onCancel}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-secondary)] space-y-1 text-[var(--text-secondary)]">
            {targetLabel && (
              <div>Resource: <strong className="text-[var(--text-primary)]">{targetLabel}</strong></div>
            )}
            {affectedCount !== null && affectedCount !== undefined && (
              <div>Estimated records affected: <strong className="tabular-nums text-[var(--text-primary)]">{affectedCount}</strong></div>
            )}
            <div>
              Reversible:{' '}
              <strong className={reversible ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
                {reversible ? 'Yes' : 'No (Permanent / Irreversible)'}
              </strong>
            </div>
            {consequences && <p className="pt-1 text-[11px] text-[var(--text-muted)]">{consequences}</p>}
            {recoveryInstructions && (
              <p className="pt-1 text-[11px] text-[var(--info)]">Recovery: {recoveryInstructions}</p>
            )}
          </div>

          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[var(--danger)]">
              {error}
            </div>
          )}

          {requireReason && (
            <div>
              <label htmlFor="hr-reason" className="block font-medium text-[var(--text-secondary)] mb-1">
                Reason for audit log *
              </label>
              <textarea
                id="hr-reason"
                rows={2}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this action is being performed..."
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              />
            </div>
          )}

          {confirmPhrase && (
            <div>
              <label htmlFor="hr-phrase" className="block font-medium text-[var(--text-secondary)] mb-1">
                Type <code className="font-mono text-[var(--text-primary)]">{confirmPhrase}</code> to confirm *
              </label>
              <input
                id="hr-phrase"
                type="text"
                required
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] font-mono focus:outline-none focus:ring-2 focus:ring-[var(--danger)]"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-secondary)]">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] font-medium cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || phraseMismatch}
              className={`px-4 py-1.5 rounded-lg font-semibold text-white cursor-pointer disabled:opacity-50 ${
                reversible ? 'bg-amber-600 hover:bg-amber-700' : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              {submitting ? 'Processing...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
