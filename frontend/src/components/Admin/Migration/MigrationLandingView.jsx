import React from 'react';
import { Download, Play, Trash2, Upload, Clock } from 'lucide-react';
import UnifiedMigrationHistory from './UnifiedMigrationHistory.jsx';
import { formatMigrationStatus, toneClasses } from '../../../utils/migrationStatus.js';

const DRAFT_STATUSES = new Set([
  'DRAFT',
  'UPLOADING',
  'DISCOVERING',
  'MAPPING',
  'VALIDATING',
  'REVIEW_REQUIRED',
  'READY',
  'APPROVED',
  'PAUSED',
]);

export default function MigrationLandingView({
  title,
  description,
  migrationType, // 'MEMBERS' | 'STAFF' | 'FINANCE'
  startLabel = 'Start Migration',
  onDownloadTemplate,
  onStartMigration,
  stats = [],
  sessions = [],
  branches = [],
  onViewReport,
  onResumeSession,
  onDownloadErrors,
  onRetryFailed,
  onCancelSession,
  onDeleteDraft,
}) {
  const typeSessions = sessions.filter(
    (s) => String(s.migrationType || 'MEMBERS').toUpperCase() === migrationType
  );
  const pendingDrafts = typeSessions.filter((s) => DRAFT_STATUSES.has(s.status));

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[18px] font-bold text-slate-900">{title}</h2>
          <p className="text-[13px] text-slate-600 mt-1 max-w-2xl">{description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onDownloadTemplate}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Download Template
          </button>
          <button
            type="button"
            onClick={onStartMigration}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold cursor-pointer transition-colors"
          >
            <Upload className="w-4 h-4" />
            {startLabel}
          </button>
        </div>
      </div>

      {/* Compact Horizontal Statistics */}
      {stats.length > 0 && (
        <div
          className={`grid grid-cols-2 sm:grid-cols-${Math.min(5, stats.length)} border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/60 overflow-hidden`}
        >
          {stats.map((st) => (
            <div key={st.label} className="px-4 py-3 bg-white">
              <div className="text-[12px] font-medium text-slate-500">{st.label}</div>
              <div className={`text-[24px] font-semibold leading-tight mt-0.5 ${st.accent || 'text-slate-900'}`}>
                {st.value}
              </div>
              {st.sub && <div className="text-[11px] text-slate-500 mt-0.5">{st.sub}</div>}
            </div>
          ))}
        </div>
      )}

      {/* Pending / Unfinished Sessions */}
      {pendingDrafts.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-700" />
              <h3 className="text-[14px] font-semibold text-slate-900">
                Unfinished Sessions ({pendingDrafts.length})
              </h3>
            </div>
            <span className="text-[12px] text-slate-600">
              Resume from your saved stage or discard unused drafts.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pendingDrafts.slice(0, 4).map((s) => {
              const st = formatMigrationStatus(s);
              return (
                <div
                  key={s._id}
                  className="rounded-lg border border-slate-200 bg-white p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-slate-900 truncate">{s.name}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-medium border ${toneClasses(st.tone)}`}>
                        {st.label}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Step {s.currentStep || 1}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onResumeSession(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-semibold cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      Resume
                    </button>
                    {onDeleteDraft && (
                      <button
                        type="button"
                        onClick={() => onDeleteDraft(s)}
                        aria-label={`Remove draft ${s.name}`}
                        className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtered Migration History */}
      <UnifiedMigrationHistory
        sessions={sessions}
        branches={branches}
        lockedType={migrationType}
        title={`${title.replace(' Migration', '')} Migration History`}
        emptyTitle={`No ${title.toLowerCase()}s yet`}
        emptyDescription={`Click "${startLabel}" above to upload a spreadsheet and begin.`}
        onViewReport={onViewReport}
        onResumeSession={onResumeSession}
        onDownloadErrors={onDownloadErrors}
        onRetryFailed={onRetryFailed}
        onCancelSession={onCancelSession}
        onDeleteDraft={onDeleteDraft}
      />
    </div>
  );
}
