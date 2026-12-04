import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, Plus, Send } from 'lucide-react';
import authService from '../../services/auth';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export default function SupportTickets() {
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [reply, setReply] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ subject: '', description: '', category: 'GENERAL', priority: 'MEDIUM' });

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authService.getToken() || localStorage.getItem('mm_auth_token') || ''}`,
  });

  const loadTickets = useCallback(async () => {
    const res = await fetch(`${API_BASE_URL}/support/tickets`, { headers: headers() });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setTickets(data.tickets || []);
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE_URL}/support/tickets`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setShowNew(false);
      setForm({ subject: '', description: '', category: 'GENERAL', priority: 'MEDIUM' });
      loadTickets();
    }
  };

  const handleReply = async (e) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    const res = await fetch(`${API_BASE_URL}/support/tickets/${selected._id}/reply`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ body: reply }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setSelected(data.ticket);
      setReply('');
      loadTickets();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="mm-page-title text-2xl sm:text-3xl">PLATFORM SUPPORT</h2>
          <p className="text-xs sm:text-sm text-[#9CA0A8] mt-1">
            Submit and track technical, billing, or biometric support tickets with {DEFAULT_SAAS_BRAND.appName}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white"
        >
          <Plus className="h-4 w-4" /> New Ticket
        </button>
      </div>

      {showNew && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-[#2B2B2B] bg-[#141414] p-5 space-y-3 text-xs">
          <input
            required
            placeholder="Subject"
            value={form.subject}
            onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
            className="w-full rounded-xl border border-[#2A2A32] bg-[#1C1C1C] px-3 py-2 text-white"
          />
          <textarea
            required
            rows={3}
            placeholder="Describe your issue..."
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="w-full rounded-xl border border-[#2A2A32] bg-[#1C1C1C] p-3 text-white"
          />
          <button type="submit" className="rounded-xl bg-[#D62E1F] px-4 py-2 text-xs font-bold uppercase text-white">
            Submit Ticket
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3">
          {tickets.map((t) => (
            <button
              key={t._id}
              type="button"
              onClick={() => setSelected(t)}
              className="w-full text-left rounded-2xl border border-[#282828] bg-[#141414] p-4 hover:border-[#F24B3D]"
            >
              <div className="flex justify-between text-xs">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <LifeBuoy className="h-3.5 w-3.5 text-[#F24B3D]" /> [{t.ticketNumber}] {t.subject}
                </span>
                <span className="font-mono text-[#F24B3D]">{t.status}</span>
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="rounded-2xl border border-[#282828] bg-[#141414] p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">[{selected.ticketNumber}] {selected.subject}</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
              {(selected.messages || []).map((m, i) => (
                <div key={i} className="rounded-xl bg-[#1A1A1A] p-3">
                  <div className="text-[11px] text-[#888] font-mono">{m.senderName} ({m.senderRole})</div>
                  <div className="mt-1 text-[#E5E5E5]">{m.body}</div>
                </div>
              ))}
            </div>
            <form onSubmit={handleReply} className="flex gap-2">
              <input
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Write a reply..."
                className="flex-1 rounded-xl border border-[#2A2A32] bg-[#1C1C1C] px-3 py-2 text-xs text-white"
              />
              <button type="submit" className="rounded-xl bg-[#D62E1F] px-3.5 py-2 text-xs text-white">
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
