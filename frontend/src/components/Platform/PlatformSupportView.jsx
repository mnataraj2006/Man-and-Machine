import React, { useState } from 'react';
import { Lock, Plus, RefreshCw, Search, Send, X } from 'lucide-react';

export default function PlatformSupportView({
  ticketsData,
  supportTenants = [],
  platformUsers = [],
  loading,
  filters,
  onChangeFilter,
  onResetFilters,
  onRefresh,
  onCreateCase,
  onReplyTicket,
  onUpdateTicket,
  onOpenTenant,
}) {
  const [showNewCase, setShowNewCase] = useState(false);
  const [caseForm, setCaseForm] = useState({
    tenantId: '',
    contactPerson: '',
    contactChannel: 'PHONE',
    category: 'GENERAL',
    priority: 'MEDIUM',
    status: 'OPEN',
    assignedToUserId: '',
    description: '',
    internalNote: '',
    resolutionDetails: '',
  });
  const [replyDrafts, setReplyDrafts] = useState({});
  const [internalFlags, setInternalFlags] = useState({});
  const [resolutionDrafts, setResolutionDrafts] = useState({});
  const [busy, setBusy] = useState(false);

  const items = ticketsData?.items || [];
  const pagination = ticketsData?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onCreateCase(caseForm);
      setShowNewCase(false);
      setCaseForm({
        tenantId: '',
        contactPerson: '',
        contactChannel: 'PHONE',
        category: 'GENERAL',
        priority: 'MEDIUM',
        status: 'OPEN',
        assignedToUserId: '',
        description: '',
        internalNote: '',
        resolutionDetails: '',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="mm-page-title">Support Case Management</h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Track gym support tickets, internal notes, assignments, and resolutions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewCase((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-3.5 py-2 font-semibold text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Log Support Case</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3.5 py-2 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-3.5 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={filters.search}
            onChange={(e) => onChangeFilter({ search: e.target.value, page: 1 })}
            placeholder="Search ticket #, subject, contact..."
            className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] pl-8 pr-8 py-2 text-[var(--text-primary)]"
          />
          {filters.search && (
            <button type="button" onClick={() => onChangeFilter({ search: '', page: 1 })} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <select value={filters.status} onChange={(e) => onChangeFilter({ status: e.target.value, page: 1 })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
          <option value="ALL">All Statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="IN_PROGRESS">IN_PROGRESS</option>
          <option value="WAITING_FOR_CUSTOMER">WAITING_FOR_CUSTOMER</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="CLOSED">CLOSED</option>
        </select>
        <select value={filters.priority} onChange={(e) => onChangeFilter({ priority: e.target.value, page: 1 })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
          <option value="ALL">All Priorities</option>
          <option value="LOW">LOW</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="HIGH">HIGH</option>
          <option value="URGENT">URGENT</option>
        </select>
        <select value={filters.tenantId} onChange={(e) => onChangeFilter({ tenantId: e.target.value, page: 1 })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
          <option value="">All Gyms</option>
          {supportTenants.map((tn) => (
            <option key={tn._id} value={tn._id}>{tn.name}</option>
          ))}
        </select>
        <select value={filters.assignedToUserId} onChange={(e) => onChangeFilter({ assignedToUserId: e.target.value, page: 1 })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
          <option value="">All Assignees</option>
          <option value="UNASSIGNED">Unassigned</option>
          {platformUsers.map((pu) => (
            <option key={pu._id} value={pu._id}>{pu.name}</option>
          ))}
        </select>
        <button type="button" onClick={onResetFilters} className="text-[#F24B3D] font-semibold hover:underline px-2 cursor-pointer">
          Reset
        </button>
      </div>

      {/* Create Case Form */}
      {showNewCase && (
        <form onSubmit={handleCreateSubmit} className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-5 space-y-3">
          <div className="font-semibold text-sm text-[var(--text-primary)]">Log New Support Case</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Gym / Tenant *</label>
              <select required value={caseForm.tenantId} onChange={(e) => setCaseForm((f) => ({ ...f, tenantId: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                <option value="">Select gym...</option>
                {supportTenants.map((tn) => <option key={tn._id} value={tn._id}>{tn.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Contact Person</label>
              <input value={caseForm.contactPerson} onChange={(e) => setCaseForm((f) => ({ ...f, contactPerson: e.target.value }))} placeholder="Gym owner or admin name" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Channel</label>
              <select value={caseForm.contactChannel} onChange={(e) => setCaseForm((f) => ({ ...f, contactChannel: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                <option value="PHONE">Phone</option>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="EMAIL">Email</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Category</label>
              <select value={caseForm.category} onChange={(e) => setCaseForm((f) => ({ ...f, category: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                <option value="BIOMETRIC">Biometric Devices &amp; Connect</option>
                <option value="MIGRATION">Member &amp; Staff Migration</option>
                <option value="ATTENDANCE">Attendance Issues</option>
                <option value="BILLING">Subscription &amp; Billing</option>
                <option value="ACCOUNT_ACCESS">Account Assistance</option>
                <option value="TECHNICAL">Technical Problems</option>
                <option value="FEATURE_REQUEST">Feature Suggestions</option>
                <option value="GENERAL">General</option>
              </select>
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Priority</label>
              <select value={caseForm.priority} onChange={(e) => setCaseForm((f) => ({ ...f, priority: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Assign To</label>
              <select value={caseForm.assignedToUserId} onChange={(e) => setCaseForm((f) => ({ ...f, assignedToUserId: e.target.value }))} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]">
                <option value="">Assign to me</option>
                {platformUsers.map((pu) => <option key={pu._id} value={pu._id}>{pu.name} ({pu.role})</option>)}
              </select>
            </div>
          </div>
          <textarea required rows={2} value={caseForm.description} onChange={(e) => setCaseForm((f) => ({ ...f, description: e.target.value }))} placeholder="Summary of the customer's issue *" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-2.5 text-[var(--text-primary)]" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input value={caseForm.internalNote} onChange={(e) => setCaseForm((f) => ({ ...f, internalNote: e.target.value }))} placeholder="Internal Note (Private from gym)" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
            <input value={caseForm.resolutionDetails} onChange={(e) => setCaseForm((f) => ({ ...f, resolutionDetails: e.target.value }))} placeholder="Resolution Details (if resolved)" className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 text-[var(--text-primary)]" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewCase(false)} className="rounded-lg border border-[var(--border-primary)] px-3 py-1.5 text-[var(--text-secondary)] cursor-pointer">Cancel</button>
            <button type="submit" disabled={busy} className="rounded-lg bg-[#D62E1F] px-4 py-1.5 font-semibold text-white cursor-pointer disabled:opacity-50">Save Case</button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-8 text-center text-[var(--text-muted)]">
          No support tickets match the current filters.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((t) => (
            <div key={t._id} className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-sm text-[var(--text-primary)]">
                    <span className="font-mono text-[#F24B3D] mr-1.5">[{t.ticketNumber}]</span>
                    {t.subject}
                  </div>
                  <div className="text-[var(--text-muted)]">
                    Tenant:{' '}
                    {t.tenantId?._id ? (
                      <button type="button" onClick={() => onOpenTenant(t.tenantId._id)} className="font-semibold text-[var(--text-primary)] hover:text-[#F24B3D] cursor-pointer">
                        {t.tenantId.name}
                      </button>
                    ) : '—'} • Channel: {t.contactChannel || 'PORTAL'} • Priority: {t.priority} • Category: {t.category}
                  </div>
                  {t.resolutionDetails && (
                    <div className="text-emerald-300 mt-1">Resolution: {t.resolutionDetails}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Assignee for ${t.ticketNumber}`}
                    value={t.assignedToUserId?._id || ''}
                    onChange={(e) => onUpdateTicket(t._id, { assignedToUserId: e.target.value || null })}
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-[var(--text-primary)] cursor-pointer"
                  >
                    <option value="">Unassigned</option>
                    {platformUsers.map((pu) => <option key={pu._id} value={pu._id}>{pu.name}</option>)}
                  </select>
                  <select
                    aria-label={`Status for ${t.ticketNumber}`}
                    value={t.status}
                    onChange={(e) =>
                      onUpdateTicket(t._id, {
                        status: e.target.value,
                        ...(resolutionDrafts[t._id] ? { resolutionDetails: resolutionDrafts[t._id] } : {}),
                      })
                    }
                    className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono text-[#F24B3D] cursor-pointer"
                  >
                    <option value="OPEN">OPEN</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="WAITING_FOR_CUSTOMER">WAITING_FOR_CUSTOMER</option>
                    <option value="RESOLVED">RESOLVED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </div>
              </div>

              {(t.messages || []).length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 max-h-44 overflow-y-auto">
                  {t.messages.map((m, idx) => (
                    <div key={m._id || idx} className={`leading-relaxed ${m.isInternalNote ? 'rounded bg-amber-500/10 px-2 py-1 border border-amber-500/20' : ''}`}>
                      {m.isInternalNote && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-300 mr-1.5">
                          <Lock className="h-2.5 w-2.5" /> Internal:
                        </span>
                      )}
                      <span className="font-semibold text-[var(--text-primary)]">{m.senderName || m.senderRole}: </span>
                      <span className="text-[var(--text-secondary)]">{m.body}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                <input
                  type="text"
                  placeholder={internalFlags[t._id] ? 'Write private internal note...' : 'Write reply to gym...'}
                  value={replyDrafts[t._id] || ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t._id]: e.target.value }))}
                  className="mm-input flex-1"
                />
                <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)] px-2 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={Boolean(internalFlags[t._id])}
                    onChange={(e) => setInternalFlags((prev) => ({ ...prev, [t._id]: e.target.checked }))}
                  />
                  Internal Note
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const body = (replyDrafts[t._id] || '').trim();
                    if (!body) return;
                    await onReplyTicket(t._id, { body, isInternalNote: Boolean(internalFlags[t._id]) });
                    setReplyDrafts((prev) => ({ ...prev, [t._id]: '' }));
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#BD2417] px-4 py-2 font-semibold text-white cursor-pointer shrink-0"
                >
                  <Send className="h-3.5 w-3.5" /> {internalFlags[t._id] ? 'Add Note' : 'Reply'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between text-[var(--text-muted)]">
        <span>Page {pagination.page} of {pagination.totalPages || 1} ({pagination.total ?? 0} total)</span>
        <div className="flex gap-2">
          <button type="button" disabled={filters.page <= 1} onClick={() => onChangeFilter({ page: filters.page - 1 })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 disabled:opacity-40 cursor-pointer">Previous</button>
          <button type="button" disabled={filters.page >= (pagination.totalPages || 1)} onClick={() => onChangeFilter({ page: filters.page + 1 })} className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] px-3 py-1.5 disabled:opacity-40 cursor-pointer">Next</button>
        </div>
      </div>
    </div>
  );
}
