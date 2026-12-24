import React, { useState, useEffect } from 'react';
import {
  Megaphone,
  Plus,
  Send,
  Building,
  CheckCircle2,
  Clock,
  Users,
  Bell,
  AlertCircle,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';

export default function Notifications() {
  const { branches } = useAdmin();
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // Broadcast Modal
  const [isBroadcastOpen, setIsBroadcastOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    message: '',
    branchId: 'ALL',
  });

  const fetchAnnouncements = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getAnnouncements();
      setAnnouncements(res.announcements || []);
    } catch (err) {
      setError(err.message || 'Failed to fetch announcements');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnnouncements();
  }, []);

  const handleBroadcastSubmit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminService.createAnnouncement(formData);
      setSuccess(res.message || 'Announcement broadcast successfully!');
      setIsBroadcastOpen(false);
      setFormData({ title: '', message: '', branchId: 'ALL' });
      fetchAnnouncements();
    } catch (err) {
      setError(err.message || 'Failed to broadcast announcement');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2
            className="text-xl sm:text-2xl font-bold uppercase tracking-tight text-[var(--text-primary)]"
          >
            NOTIFICATIONS &amp; BROADCAST ANNOUNCEMENTS
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Broadcast official gym announcements, schedule revisions, and holiday notices to client notifications and email.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsBroadcastOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white transition-all cursor-pointer shadow-lg shadow-[#F24B3D]/10"
        >
          <Send className="w-4 h-4" />
          <span>New Broadcast</span>
        </button>
      </div>

      {/* Global Notice */}
      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">{error}</div>}
      {success && <div className="p-3 rounded-xl bg-green-500/10 border border-green-500/30 text-green-400 text-xs">{success}</div>}

      {/* ── BROADCAST HISTORY LIST ── */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5">
        <h3
          className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)] mb-4 flex items-center gap-2"
        >
          <Megaphone className="w-4 h-4 text-[var(--accent-primary)]" />
          <span>Sent Announcements Log</span>
        </h3>

        {loading ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">Loading announcement history...</div>
        ) : announcements.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            No announcements have been broadcast yet. Click "New Broadcast" to dispatch notices to athletes.
          </div>
        ) : (
          <div className="space-y-3">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[var(--accent-solid)]/10 border border-[#F24B3D]/20 flex items-center justify-center text-[var(--accent-primary)] shrink-0 mt-0.5">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[var(--text-primary)]">{ann.title}</h4>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">{ann.message}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--text-muted)] shrink-0 md:self-center">
                  <Clock className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span>
                    {new Date(ann.createdAt).toLocaleDateString()} at{' '}
                    {new Date(ann.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── BROADCAST ANNOUNCEMENT MODAL ── */}
      {isBroadcastOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 ">
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg w-full max-w-md p-6 relative">
            <h3
              className="text-lg font-bold uppercase tracking-tight text-[var(--text-primary)] mb-4"
            >
              Broadcast Official Announcement
            </h3>

            <form onSubmit={handleBroadcastSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Target Branch Audience</label>
                <select
                  value={formData.branchId}
                  onChange={(e) => setFormData({ ...formData, branchId: e.target.value })}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                >
                  <option value="ALL">All Branches</option>
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.city} Branch Only
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Announcement Title</label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  placeholder="e.g. Special Holiday Hours / Steam Bath Maintenance"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Notice Message</label>
                <textarea
                  rows={4}
                  required
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] focus:border-[#F24B3D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D]"
                  placeholder="Enter notice details. This will appear instantly on athlete dashboards and notification center..."
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsBroadcastOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="px-5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
                >
                  {sending ? 'Broadcasting...' : 'Broadcast to Athletes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
