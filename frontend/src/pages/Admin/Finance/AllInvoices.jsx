import React, { useState, useEffect } from 'react';
import {
  Search,
  Plus,
  MoreVertical,
  Eye,
  Printer,
  Download,
  CreditCard,
  Ban,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import financeService from '../../../services/financeService.js';
import adminService from '../../../services/adminService.js';
import { useAdmin } from '../../../components/Admin/AdminLayout.jsx';
import PortalActionMenu from '../../../components/Common/PortalActionMenu.jsx';
import {
  formatINR,
  formatISTDate,
  resolveInvoiceMemberName,
  resolveInvoiceMemberId,
  InvoiceStatusBadge,
  ExportButtons,
  EmptyFinanceState,
  InvoiceDetailModal,
  RecordPaymentModal,
  ReceiptModal,
  CreateInvoiceModal,
  getInvoicePrintHtml,
  printDocumentHtml,
  downloadDocumentHtml,
} from '../../../components/Finance/FinanceShared.jsx';
import { downloadThermalPdf } from '../../../services/printService.js';

export default function AllInvoices() {
  const { branches, selectedBranch } = useAdmin();
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState([]);
  const [totals, setTotals] = useState({ totalAmount: 0, paidAmount: 0, balanceAmount: 0 });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Filters
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Shared Metadata & Modals
  const [config, setConfig] = useState(null);
  const [clients, setClients] = useState([]);
  const [viewInvoiceId, setViewInvoiceId] = useState(null);
  const [payInvoice, setPayInvoice] = useState(null);
  const [activeReceipt, setActiveReceipt] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);

  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
  }, [selectedBranch]);

  useEffect(() => {
    Promise.all([financeService.getConfig(), adminService.getClients({ limit: 200 })])
      .then(([cfgRes, clRes]) => {
        setConfig(cfgRes.config);
        setClients(clRes.clients || []);
      })
      .catch(() => {});
  }, []);

  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const res = await financeService.getInvoices({
        page,
        limit: 20,
        search,
        branchId: branchFilter,
        status: statusFilter,
        paymentMethod: methodFilter,
        startDate,
        endDate,
      });
      setInvoices(res.invoices || []);
      setTotals(res.totals || { totalAmount: 0, paidAmount: 0, balanceAmount: 0 });
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total || 0);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInvoices();
  }, [page, branchFilter, statusFilter, methodFilter, startDate, endDate]);

  const handleCancelInvoice = async (inv) => {
    setOpenMenuId(null);
    const reason = window.prompt(`Cancel invoice ${inv.invoiceNumber}? Provide audit reason:`, 'Cancelled by admin');
    if (reason === null) return;
    try {
      await financeService.cancelInvoice(inv._id, reason);
      fetchInvoices();
    } catch (err) {
      alert(err.message || 'Failed to cancel invoice');
    }
  };

  const buildExportRows = async () => {
    const res = await financeService.getInvoices({
      page: 1,
      limit: 200,
      search,
      branchId: branchFilter,
      status: statusFilter,
      paymentMethod: methodFilter,
      startDate,
      endDate,
    });
    return (res.invoices || []).map((inv) => ({
      InvoiceNo: inv.invoiceNumber,
      DateIST: formatISTDate(inv.invoiceDate),
      Member: resolveInvoiceMemberName(inv),
      MemberID: resolveInvoiceMemberId(inv),
      Branch: inv.branchId?.city || '',
      Description: inv.description,
      Amount: inv.totalAmount,
      PaidAmount: inv.paidAmount,
      Balance: inv.balanceAmount,
      PaymentMethod: inv.paymentMethod,
      Status: inv.status,
      CreatedBy: inv.createdBy?.name || 'System',
    }));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            All invoices
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            View, manage and track your gym&apos;s billing records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportButtons
            onCSV={async () => financeService.exportToCSV(await buildExportRows(), `invoices_${Date.now()}.csv`)}
            onExcel={async () => financeService.exportToExcel(await buildExportRows(), `invoices_${Date.now()}.xls`, 'Invoices')}
          />
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Create Manual Invoice</span>
          </button>
        </div>
      </div>

      {/* Compact Financial Summary Strip */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-[var(--border-secondary)]">
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Total invoiced</div>
            <div className="font-mono tabular-nums text-lg font-bold text-[var(--text-primary)] mt-0.5">
              {formatINR(totals.totalAmount)}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Amount collected</div>
            <div className="font-mono tabular-nums text-lg font-bold text-[var(--success)] mt-0.5">
              {formatINR(totals.paidAmount)}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Outstanding balance</div>
            <div className={`font-mono tabular-nums text-lg font-bold mt-0.5 ${Number(totals.balanceAmount || 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]'}`}>
              {formatINR(totals.balanceAmount)}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Total invoices</div>
            <div className="font-mono tabular-nums text-lg font-bold text-[var(--text-primary)] mt-0.5">
              {Number(totalCount || 0).toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          fetchInvoices();
        }}
        className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
      >
        <div className="relative lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search invoice #, member, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </div>
        <select
          value={branchFilter}
          onChange={(e) => {
            setBranchFilter(e.target.value);
            setPage(1);
          }}
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All branches</option>
          {branches.map((b) => (
            <option key={b._id} value={b._id}>
              {b.city}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All statuses</option>
          <option value="PAID">Paid</option>
          <option value="PARTIALLY_PAID">Partially paid</option>
          <option value="PENDING">Pending</option>
          <option value="REFUNDED">Refunded</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select
          value={methodFilter}
          onChange={(e) => {
            setMethodFilter(e.target.value);
            setPage(1);
          }}
          className="bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All methods</option>
          {(config?.paymentMethods || []).map((m) => (
            <option key={m.code} value={m.code}>
              {m.label}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-2 py-2 text-xs text-[var(--text-primary)]"
          />
          <button
            type="submit"
            className="px-3 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-primary)] cursor-pointer shrink-0"
          >
            Go
          </button>
        </div>
      </form>

      {loading ? (
        <div className="h-56 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />
      ) : invoices.length === 0 ? (
        <EmptyFinanceState />
      ) : (
        <>
          {/* Desktop Table (>= 1024px) */}
          <div className="hidden lg:block bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[var(--bg-secondary)] text-[11px] font-medium text-[var(--text-muted)] border-b border-[var(--border-primary)]">
                  <tr>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-3 py-3">Date</th>
                    <th className="px-3 py-3">Member</th>
                    <th className="px-3 py-3">Branch</th>
                    <th className="px-3 py-3">Description</th>
                    <th className="px-3 py-3 text-right">Total</th>
                    <th className="px-3 py-3 text-right">Paid</th>
                    <th className="px-3 py-3 text-right">Balance</th>
                    <th className="px-3 py-3">Method</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Created by</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-secondary)]">
                  {invoices.map((inv) => {
                    const mName = resolveInvoiceMemberName(inv);
                    const mId = resolveInvoiceMemberId(inv);
                    const isUnavailable = mName === 'Unavailable member';
                    return (
                    <tr key={inv._id} className="hover:bg-[var(--bg-hover)] transition-colors">
                      <td className="px-4 py-3 font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap">{inv.invoiceNumber}</td>
                      <td className="px-3 py-3 text-[var(--text-muted)] whitespace-nowrap">{formatISTDate(inv.invoiceDate)}</td>
                      <td className="px-3 py-3">
                        <div className={isUnavailable ? 'italic text-[var(--text-muted)]' : 'font-medium text-[var(--text-primary)]'}>
                          {mName}
                        </div>
                        {mId && <div className="text-[10px] font-mono text-[var(--text-muted)]">ID: {mId}</div>}
                      </td>
                      <td className="px-3 py-3 text-[var(--text-secondary)]">{inv.branchId?.city || '—'}</td>
                      <td className="px-3 py-3 text-[var(--text-muted)] max-w-[200px] truncate" title={inv.description}>{inv.description}</td>
                      <td className="px-3 py-3 text-right font-mono text-[var(--text-primary)] tabular-nums">{formatINR(inv.totalAmount)}</td>
                      <td className="px-3 py-3 text-right font-mono text-[var(--success)] tabular-nums">{formatINR(inv.paidAmount)}</td>
                      <td className={`px-3 py-3 text-right font-mono font-semibold tabular-nums ${Number(inv.balanceAmount || 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'}`}>{formatINR(inv.balanceAmount)}</td>
                      <td className="px-3 py-3 text-[var(--text-secondary)]">{inv.paymentMethod}</td>
                      <td className="px-3 py-3"><InvoiceStatusBadge status={inv.status} /></td>
                      <td className="px-3 py-3 text-[var(--text-muted)]">{inv.createdBy?.name || 'System'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => setViewInvoiceId(inv._id)} title="View details" className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-primary)] cursor-pointer">
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => printDocumentHtml(getInvoicePrintHtml(inv))} title="Print invoice" className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] cursor-pointer">
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => downloadThermalPdf(inv, 'INVOICE')} title="Download PDF" className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-primary)] cursor-pointer">
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {inv.balanceAmount > 0 && !['CANCELLED', 'REFUNDED', 'PAID'].includes(inv.status) && (
                            <button type="button" onClick={() => setPayInvoice(inv)} title="Record payment" className="p-1.5 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white cursor-pointer">
                              <CreditCard className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {inv.paidAmount === 0 && inv.status !== 'CANCELLED' && (
                            <button type="button" onClick={() => handleCancelInvoice(inv)} title="Cancel invoice" className="p-1.5 rounded-md bg-rose-500/15 text-[var(--danger)] border border-rose-500/30 cursor-pointer">
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );})}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Cards (< 1024px) */}
          <div className="lg:hidden space-y-3">
            {invoices.map((inv) => {
              const mName = resolveInvoiceMemberName(inv);
              const mId = resolveInvoiceMemberId(inv);
              return (
              <div key={inv._id} className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-3 relative">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[var(--accent-primary)]">{inv.invoiceNumber}</p>
                    <p className={mName === 'Unavailable member' ? 'text-sm italic text-[var(--text-muted)]' : 'text-sm font-semibold text-[var(--text-primary)]'}>
                      {mName}{mId ? ` · ID: ${mId}` : ''}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">{inv.branchId?.city} · {formatISTDate(inv.invoiceDate)}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <InvoiceStatusBadge status={inv.status} />
                    <PortalActionMenu
                      open={openMenuId === inv._id}
                      onOpenChange={(nextOpen) => setOpenMenuId(nextOpen ? inv._id : null)}
                      menuWidth={184}
                      theme="dark"
                      ariaLabel="Invoice actions"
                      trigger={
                        <button
                          type="button"
                          onClick={() => setOpenMenuId(openMenuId === inv._id ? null : inv._id)}
                          aria-label="Invoice actions"
                          aria-haspopup="menu"
                          aria-expanded={openMenuId === inv._id}
                          className="p-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      }
                    >
                      <div className="text-xs">
                        <button type="button" onClick={() => { setOpenMenuId(null); setViewInvoiceId(inv._id); }} className="w-full text-left px-3 py-2 hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">
                          View Details
                        </button>
                        {inv.balanceAmount > 0 && !['CANCELLED', 'REFUNDED', 'PAID'].includes(inv.status) && (
                          <button type="button" onClick={() => { setOpenMenuId(null); setPayInvoice(inv); }} className="w-full text-left px-3 py-2 hover:bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-bold cursor-pointer">
                            Record Payment
                          </button>
                        )}
                        <button type="button" onClick={() => { setOpenMenuId(null); printDocumentHtml(getInvoicePrintHtml(inv)); }} className="w-full text-left px-3 py-2 hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">
                          Print
                        </button>
                        <button type="button" onClick={() => { setOpenMenuId(null); downloadThermalPdf(inv, 'INVOICE'); }} className="w-full text-left px-3 py-2 hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer">
                          Download
                        </button>
                        {inv.paidAmount === 0 && inv.status !== 'CANCELLED' && (
                          <button type="button" onClick={() => { setOpenMenuId(null); handleCancelInvoice(inv); }} className="w-full text-left px-3 py-2 hover:bg-[var(--bg-elevated)] text-rose-400 cursor-pointer">
                            Cancel Invoice
                          </button>
                        )}
                      </div>
                    </PortalActionMenu>
                  </div>
                </div>

                <p className="text-xs text-[var(--text-muted)] line-clamp-2">{inv.description}</p>

                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs">
                  <div>
                    <span className="text-[11px] text-[var(--text-muted)] block">Total</span>
                    <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">{formatINR(inv.totalAmount)}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[var(--text-muted)] block">Paid</span>
                    <span className="font-mono font-semibold text-[var(--success)] tabular-nums">{formatINR(inv.paidAmount)}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[var(--text-muted)] block">Balance</span>
                    <span className={`font-mono font-semibold tabular-nums ${Number(inv.balanceAmount || 0) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'}`}>{formatINR(inv.balanceAmount)}</span>
                  </div>
                </div>
              </div>
              );
            })}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Showing {invoices.length} of {totalCount} invoices</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono tabular-nums">Page {page} / {totalPages}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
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
        onRefresh={fetchInvoices}
      />

      <RecordPaymentModal
        invoice={payInvoice}
        paymentMethods={config?.paymentMethods || []}
        onClose={() => setPayInvoice(null)}
        onSuccess={(res) => {
          setPayInvoice(null);
          if (res?.receipt) setActiveReceipt(res.receipt);
          fetchInvoices();
        }}
      />

      <ReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />

      {showCreateModal && (
        <CreateInvoiceModal
          branches={branches}
          clients={clients}
          config={config}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            setShowCreateModal(false);
            fetchInvoices();
          }}
        />
      )}
    </div>
  );
}
