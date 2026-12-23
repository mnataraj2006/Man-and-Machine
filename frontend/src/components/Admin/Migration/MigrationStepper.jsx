import React from 'react';
import { Check, ChevronLeft, ChevronRight, X, Save } from 'lucide-react';

export default function MigrationStepper({
  steps = [],
  currentStep = 1,
  onStepSelect = null,
  maxCompletedStep = 0,
}) {
  return (
    <nav aria-label="Migration progress" className="w-full overflow-x-auto pb-1">
      <ol className="flex items-center gap-2 min-w-max">
        {steps.map((step, idx) => {
          const stepNum = step.id ?? idx + 1;
          const isCurrent = stepNum === currentStep;
          const isCompleted = stepNum < currentStep || stepNum <= maxCompletedStep;
          const canNavigate =
            typeof onStepSelect === 'function' && isCompleted && !isCurrent && !step.disabled;

          return (
            <li key={stepNum} className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canNavigate}
                onClick={() => canNavigate && onStepSelect(stepNum)}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-[13px] transition-colors ${
                  isCurrent
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-solid)] text-[var(--text-primary)] font-semibold'
                    : isCompleted
                      ? 'bg-[var(--bg-card)] border-emerald-500/40 text-[var(--text-primary)] font-medium hover:bg-[var(--bg-hover)] cursor-pointer'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-muted)] font-medium cursor-default'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-bold shrink-0 ${
                    isCurrent
                      ? 'bg-[var(--accent-solid)] text-white'
                      : isCompleted
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'
                  }`}
                >
                  {isCompleted && !isCurrent ? <Check className="w-3 h-3" /> : stepNum}
                </span>
                <span className="whitespace-nowrap">{step.label}</span>
              </button>
              {idx < steps.length - 1 && (
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function MigrationWizardFooter({
  onBack = null,
  onContinue = null,
  onSaveDraft = null,
  onCancel = null,
  backLabel = 'Back',
  continueLabel = 'Continue',
  continueDisabled = false,
  busy = false,
}) {
  return (
    <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-[var(--border-primary)]">
      <div className="flex flex-wrap items-center gap-2">
        {onCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Cancel Migration
          </button>
        )}
        {onSaveDraft && (
          <button
            type="button"
            disabled={busy}
            onClick={onSaveDraft}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save Draft
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onBack && (
          <button
            type="button"
            disabled={busy}
            onClick={onBack}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            {backLabel}
          </button>
        )}
        {onContinue && (
          <button
            type="button"
            disabled={busy || continueDisabled}
            onClick={onContinue}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer transition-colors"
          >
            <span>{busy ? 'Processing...' : continueLabel}</span>
            {!busy && <ChevronRight className="w-4 h-4" />}
          </button>
        )}
      </div>
    </div>
  );
}
