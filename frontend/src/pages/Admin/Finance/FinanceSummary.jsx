import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  Wallet,
  Clock,
  Receipt,
  Building2,
  ArrowDownRight,
  AlertCircle,
  Bell,
  CreditCard,
  Eye,
  Calendar,
} from 'lucide-react';
import financeService from '../../../services/financeService.js';
import { useAdmin } from '../../../components/Admin/AdminLayout.jsx';
import {
  formatINR,
  formatISTDate,
  InvoiceStatusBadge,
  EmptyFinanceState,
  InvoiceDetailModal,
  RecordPaymentModal,
  ReceiptModal,
} from '../../../components/Finance/FinanceShared.jsx';

export default function FinanceSummary({ onNavigate }) {
  const { branches, selectedBranch } = useAdmin();
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [sourceOrigin, setSourceOrigin] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);
  const [config, setConfig] = useState(null);

  // Outstanding list filters
  const [outstandingSearch, setOutstandingSearch] = useState('');
  const [outstandingDueDate, setOutstandingDueDate] = useState('');
  const [outstandingMinAmount, setOutstandingMinAmount] = useState('');

  // Modals
  const [viewInvoiceId, setViewInvoiceId] = useState(null);
  const [payInvoice, setPayInvoice] = useState(null);
  const [activeReceipt, setActiveReceipt] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
  }, [selectedBranch]);

  const loadSummary = async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, cfgRes] = await Promise.all([
        financeService.getSummary({ branchId: branchFilter, startDate, endDate, sourceOrigin }),
        financeService.getConfig(),
      ]);
      setSummary(sumRes.summary);
      setConfig(cfgRes.config);
    } catch (err) {
      setError(err.message || 'Failed to load finance summary');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, [branchFilter, startDate, endDate, sourceOrigin]);

  const handleSendReminder = async (inv) => {
    try {
      const res = await financeService.sendInvoiceReminder(inv._id);
      setNotice(res.message || `Reminder sent for ${inv.invoiceNumber}`);
      setTimeout(() => setNotice(''), 4000);
    } catch (err) {
      alert(err.message || 'Failed to send reminder');
    }
  };

  const filteredOutstanding = (summary?.outstandingInvoices || []).filter((inv) => {
    if (outstandingSearch.trim()) {
      const q = outstandingSearch.trim().toLowerCase();
      const nameMatch = (inv.clientId?.name || '').toLowerCase().includes(q);
      const numMatch = (inv.invoiceNumber || '').toLowerCase().includes(q);
      if (!nameMatch && !numMatch) return false;
    }
    if (outstandingDueDate && inv.dueDate) {
      const dueStr = new Date(inv.dueDate).toISOString().slice(0, 10);
      if (dueStr > outstandingDueDate) return false;
    }
    if (outstandingMinAmount && Number(inv.balanceAmount) < Number(outstandingMinAmount)) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold uppercase tracking-tight text-[var(--text-primary)]">
            FINANCE SUMMARY &amp; OVERVIEW
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Single source of truth across invoices, collections, pending balances, and expenses (IST / INR).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Branch filter"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.city}
              </option>
            ))}
          </select>
          <select
            aria-label="Record source filter"
            value={sourceOrigin}
            onChange={(e) => setSourceOrigin(e.target.value)}
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All records</option>
            <option value="GYMOS">GymOS records</option>
            <option value="MIGRATED">Imported historical records</option>
          </select>
          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
          />
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
          />
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className="px-3 py-2 rounded-xl bg-[var(--bg-elevated)] text-xs font-bold uppercase text-[var(--text-muted)] border border-[var(--border-primary)] cursor-pointer"
            >
              Reset Dates
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs">
          {notice}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="h-28 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)]" />
          ))}
        </div>
      ) : (
        <>
          {/* 7 Required KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/invoices/today')}
              className="text-left bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 hover:border-[#F24B3D]/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">Today&apos;s Collection</span>
                <Calendar className="w-4 h-4 text-[var(--accent-primary)]" />
              </div>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatINR(summary?.todayCollection)}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">IST Date: {summary?.todayDate || '—'}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/collections/monthly')}
              className="text-left bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 hover:border-[#F24B3D]/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">This Month</span>
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatINR(summary?.thisMonthCollection)}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">Confirmed paid this month</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/collections/monthly')}
              className="text-left bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 hover:border-[#F24B3D]/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">This Year</span>
                <Wallet className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatINR(summary?.thisYearCollection)}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">YTD collected revenue</span>
            </button>

            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">Pending Balance</span>
                <Clock className="w-4 h-4 text-amber-400" />
              </div>
              <p className="text-2xl font-bold text-[var(--accent-primary)] mt-2 tabular-nums">
                {formatINR(summary?.pendingBalance)}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">
                {summary?.pendingInvoicesCount || 0} outstanding invoices
              </span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/expenses')}
              className="text-left bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 hover:border-[#F24B3D]/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">Total Expenses</span>
                <ArrowDownRight className="w-4 h-4 text-rose-400" />
              </div>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {formatINR(summary?.totalExpenses)}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">
                This month: {formatINR(summary?.monthExpenses)}
              </span>
            </button>

            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">Net Revenue</span>
                <TrendingUp className="w-4 h-4 text-[var(--accent-primary)]" />
              </div>
              <p className="text-2xl font-bold text-emerald-400 mt-2 tabular-nums">
                {formatINR(summary?.netRevenue)}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">
                Collected ({formatINR(summary?.collectedRevenue)}) - Refunds ({formatINR(summary?.refunds)}) - Expenses
              </span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('/admin/finance/invoices')}
              className="text-left bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 hover:border-[#F24B3D]/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase text-[var(--text-muted)]">Total Invoices</span>
                <Receipt className="w-4 h-4 text-[var(--accent-primary)]" />
              </div>
              <p className="text-2xl font-bold text-[var(--text-primary)] mt-2 tabular-nums">
                {summary?.totalInvoices ?? 0}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">
                Gross billed: {formatINR(summary?.grossRevenue)}
              </span>
            </button>
          </div>

          {/* Payment Method Breakdown & Branch Finance Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Payment Method Breakdown */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Collections by Payment Method
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">Actual settled receipts (Cash vs UPI vs Card)</p>
              </div>
              {summary?.paymentMethodBreakdown?.length ? (
                <div className="space-y-3">
                  {summary.paymentMethodBreakdown.map((pm) => (
                    <div key={pm.code} className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-[var(--text-primary)]">{pm.label}</span>
                        <span className="block text-[11px] font-mono text-[var(--text-muted)]">
                          {pm.count} payments • Today: {formatINR(pm.todayAmount)}
                        </span>
                      </div>
                      <span className="text-sm font-mono font-bold text-[var(--accent-primary)] tabular-nums">{formatINR(pm.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)] py-4">No financial transactions yet.</p>
              )}
            </div>

            {/* Branch-wise Summary */}
            <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    Branch-Wise Finance Summary
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">Live collections, expenses, and outstanding dues across branches</p>
                </div>
                <Building2 className="w-4 h-4 text-[var(--accent-primary)]" />
              </div>

              {summary?.branchBreakdown?.length ? (
                <>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[var(--bg-secondary)] text-[11px] font-mono uppercase text-[var(--text-muted)] border-y border-[var(--border-primary)]">
                        <tr>
                          <th className="px-3 py-2.5">Branch</th>
                          <th className="px-3 py-2.5 text-right">Collected</th>
                          <th className="px-3 py-2.5 text-right">Expenses</th>
                          <th className="px-3 py-2.5 text-right">Outstanding</th>
                          <th className="px-3 py-2.5 text-right">Net Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-secondary)]">
                        {summary.branchBreakdown.map((b) => (
                          <tr key={b.branchId}>
                            <td className="px-3 py-3 font-bold text-[var(--text-primary)]">{b.city}</td>
                            <td className="px-3 py-3 text-right font-mono text-emerald-400 tabular-nums">{formatINR(b.collectedRevenue)}</td>
                            <td className="px-3 py-3 text-right font-mono text-rose-400 tabular-nums">{formatINR(b.expenses)}</td>
                            <td className="px-3 py-3 text-right font-mono text-amber-400 tabular-nums">{formatINR(b.outstanding)}</td>
                            <td className="px-3 py-3 text-right font-mono font-bold text-[var(--text-primary)] tabular-nums">{formatINR(b.netRevenue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="md:hidden space-y-2.5">
                    {summary.branchBreakdown.map((b) => (
                      <div key={b.branchId} className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2 text-xs">
                        <div className="flex justify-between font-bold text-[var(--text-primary)]">
                          <span>{b.city} Branch</span>
                          <span className="font-mono text-emerald-400">Net: {formatINR(b.netRevenue)}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div><span className="text-[var(--text-muted)] block">Collected</span>{formatINR(b.collectedRevenue)}</div>
                          <div><span className="text-[var(--text-muted)] block">Expenses</span>{formatINR(b.expenses)}</div>
                          <div><span className="text-[var(--text-muted)] block">Pending</span>{formatINR(b.outstanding)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <EmptyFinanceState />
              )}
            </div>
          </div>

          {/* Pending Balances / Outstanding Invoices Section */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Pending Balances &amp; Outstanding Dues ({filteredOutstanding.length})
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Derived automatically from Invoice total minus settled Payments.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Member or Invoice #"
                  value={outstandingSearch}
                  onChange={(e) => setOutstandingSearch(e.target.value)}
                  className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-primary)]"
                />
                <input
                  type="date"
                  aria-label="Filter due date"
                  title="Due before date"
                  value={outstandingDueDate}
                  onChange={(e) => setOutstandingDueDate(e.target.value)}
                  className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-primary)]"
                />
                <input
                  type="number"
                  placeholder="Min ₹ balance"
                  value={outstandingMinAmount}
                  onChange={(e) => setOutstandingMinAmount(e.target.value)}
                  className="w-32 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            {filteredOutstanding.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4 text-center">No outstanding balances matching current filters.</p>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[var(--bg-secondary)] text-[11px] font-mono uppercase text-[var(--text-muted)] border-y border-[var(--border-primary)]">
                      <tr>
                        <th className="px-3 py-2.5">Member</th>
                        <th className="px-3 py-2.5">Invoice</th>
                        <th className="px-3 py-2.5">Branch</th>
                        <th className="px-3 py-2.5">Due Date</th>
                        <th className="px-3 py-2.5 text-right">Total</th>
                        <th className="px-3 py-2.5 text-right">Paid</th>
                        <th className="px-3 py-2.5 text-right">Balance</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-secondary)]">
                      {filteredOutstanding.map((inv) => (
                        <tr key={inv._id}>
                          <td className="px-3 py-3 font-semibold text-[var(--text-primary)]">{inv.clientId?.name || 'Member'}</td>
                          <td className="px-3 py-3 font-mono text-[var(--text-primary)]">{inv.invoiceNumber}</td>
                          <td className="px-3 py-3 text-[var(--text-muted)]">{inv.branchId?.city || '—'}</td>
                          <td className="px-3 py-3 text-[var(--text-muted)]">{formatISTDate(inv.dueDate)}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{formatINR(inv.totalAmount)}</td>
                          <td className="px-3 py-3 text-right font-mono text-emerald-400 tabular-nums">{formatINR(inv.paidAmount)}</td>
                          <td className="px-3 py-3 text-right font-mono font-bold text-[var(--accent-primary)] tabular-nums">{formatINR(inv.balanceAmount)}</td>
                          <td className="px-3 py-3"><InvoiceStatusBadge status={inv.status} /></td>
                          <td className="px-3 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewInvoiceId(inv._id)}
                                title="View Invoice"
                                className="p-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-primary)] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPayInvoice(inv)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--accent-solid)] text-white text-[11px] font-bold uppercase cursor-pointer"
                              >
                                Record Payment
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSendReminder(inv)}
                                title="Send Reminder"
                                className="p-1.5 rounded-lg bg-[var(--bg-elevated)] text-amber-400 border border-[var(--border-primary)] cursor-pointer"
                              >
                                <Bell className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden space-y-3">
                  {filteredOutstanding.map((inv) => (
                    <div key={inv._id} className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-[var(--text-primary)]">{inv.clientId?.name || 'Member'}</p>
                          <p className="font-mono text-[11px] text-[var(--text-muted)]">{inv.invoiceNumber} • {inv.branchId?.city}</p>
                        </div>
                        <InvoiceStatusBadge status={inv.status} />
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                        <div><span className="text-[var(--text-muted)] block">Total</span>{formatINR(inv.totalAmount)}</div>
                        <div><span className="text-[var(--text-muted)] block">Paid</span><span className="text-emerald-400 tabular-nums">{formatINR(inv.paidAmount)}</span></div>
                        <div><span className="text-[var(--text-muted)] block">Balance</span><span className="font-bold text-[var(--accent-primary)] tabular-nums">{formatINR(inv.balanceAmount)}</span></div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-secondary)]">
                        <button type="button" onClick={() => setViewInvoiceId(inv._id)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] font-bold uppercase text-[11px] cursor-pointer">
                          View Invoice
                        </button>
                        <button type="button" onClick={() => handleSendReminder(inv)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] text-amber-400 font-bold uppercase text-[11px] cursor-pointer">
                          Remind
                        </button>
                        <button type="button" onClick={() => setPayInvoice(inv)} className="px-3 py-1.5 rounded-lg bg-[var(--accent-solid)] text-white font-bold uppercase text-[11px] cursor-pointer">
                          Pay
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      <InvoiceDetailModal
        invoiceId={viewInvoiceId}
        onClose={() => setViewInvoiceId(null)}
        onRecordPayment={(inv) => {
          setViewInvoiceId(null);
          setPayInvoice(inv);
        }}
        onViewReceipt={(rcp) => setActiveReceipt(rcp)}
        onRefresh={loadSummary}
      />

      <RecordPaymentModal
        invoice={payInvoice}
        paymentMethods={config?.paymentMethods || []}
        onClose={() => setPayInvoice(null)}
        onSuccess={(res) => {
          setPayInvoice(null);
          if (res?.receipt) setActiveReceipt(res.receipt);
          loadSummary();
        }}
      />

      <ReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
    </div>
  );
}
