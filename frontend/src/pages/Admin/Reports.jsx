import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Users,
  CreditCard,
  CalendarCheck,
  TrendingUp,
  Receipt,
  ArrowDownRight,
  Dumbbell,
  UserPlus,
  Building2,
  ShieldCheck,
  UserCog,
  FileEdit,
  CalendarPlus,
  Trash2,
  Layers,
  ArrowUpCircle,
  ArrowLeft,
  Download,
  FileSpreadsheet,
  Printer,
  Search,
  RotateCcw,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  Eye,
  Clock,
} from 'lucide-react';
import reportService from '../../services/reportService.js';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import AuditActivityDrawer from '../../components/Admin/AuditActivityDrawer.jsx';
import {
  TrendAreaChart,
  ComparisonBarChart,
  DistributionDonutChart,
} from '../../components/Admin/ReportCharts.jsx';

const REPORT_GROUPS = [
  {
    title: 'Members & Operations',
    description: 'Registrations, active memberships, renewals, attendance and leads.',
    items: [
      { key: 'members', label: 'Member Reports', desc: 'Registrations, active/inactive, branch and trainer breakdown.', icon: Users },
      { key: 'memberships', label: 'Membership Reports', desc: 'Active, expiring soon, plan distribution and renewals.', icon: CreditCard },
      { key: 'upgrades', label: 'Membership Upgrade Report', desc: 'Scheduled and immediate upgrades, credits applied and collections.', icon: ArrowUpCircle },
      { key: 'attendance', label: 'Attendance Reports', desc: 'Daily trends, check-ins, percentage and low attendance.', icon: CalendarCheck },
      { key: 'trainers', label: 'Trainer Reports', desc: 'Assigned clients, sessions completed and workload.', icon: Dumbbell },
      { key: 'leads', label: 'Lead Reports', desc: 'Enquiries, follow-ups, sources and conversion rate.', icon: UserPlus },
    ],
  },
  {
    title: 'Finance',
    description: 'Revenue, collections, expenses, balances and adjustments.',
    items: [
      { key: 'revenue', label: 'Revenue Reports', desc: 'Gross, collected, pending, refunds and net revenue.', icon: TrendingUp },
      { key: 'payments', label: 'Payment Reports', desc: 'Payment methods, paid/partial/pending and balances.', icon: Receipt },
      { key: 'expenses', label: 'Expense Reports', desc: 'Category breakdown, daily/monthly and vendor spend.', icon: ArrowDownRight },
    ],
  },
  {
    title: 'Management & Accountability',
    description: 'Branch comparison and centralized employee activity audit trail.',
    items: [
      { key: 'branches', label: 'Branch Reports', desc: 'Multi-branch side-by-side revenue and attendance comparison.', icon: Building2 },
      { key: 'audit', label: 'Employee Activity & Audit', desc: 'Centralized chronological trail of all staff actions.', icon: ShieldCheck, isAudit: true },
      { key: 'member-modifications', label: 'Member Modifications', desc: 'Field-level changes to member profiles and transfers.', icon: UserCog, isAudit: true },
      { key: 'membership-modifications', label: 'Membership Modifications', desc: 'Manual plan, start date, expiry, freeze and status changes.', icon: FileEdit, isAudit: true },
      { key: 'membership-extensions', label: 'Membership Extensions', desc: 'Complimentary and paid extensions granted by staff.', icon: CalendarPlus, isAudit: true },
      { key: 'member-deletions', label: 'Deletions & Restorations', desc: 'Soft deletes, permanent deletes, bulk deletes and restores.', icon: Trash2, isAudit: true },
      { key: 'plan-changes', label: 'Plan Changes', desc: 'Price, duration, status and availability modifications.', icon: Layers, isAudit: true },
    ],
  },
];

const ALL_REPORTS = REPORT_GROUPS.flatMap((g) => g.items);

const DATE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This week' },
  { key: 'last_week', label: 'Last week' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'last_30_days', label: 'Last 30 days' },
  { key: 'last_90_days', label: 'Last 90 days' },
  { key: 'this_year', label: 'This year' },
  { key: 'custom', label: 'Custom range' },
];

const RECENT_KEY = 'gymos_recent_reports';

const fmtMoney = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—');
const fmtDateTime = (d) =>
  d
    ? new Date(d).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : '—';

const AUDIT_KEYS = new Set([
  'audit',
  'member-modifications',
  'membership-modifications',
  'membership-extensions',
  'member-deletions',
  'plan-changes',
]);

const severityClass = (s) =>
  s === 'CRITICAL'
    ? 'bg-red-500/15 text-red-600 border-red-500/30'
    : s === 'SENSITIVE'
    ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-primary)]';

const humanAction = (action) =>
  String(action || '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

export default function Reports({ initialCategory = null, onNavigate }) {
  const { branches, selectedBranch } = useAdmin();

  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [reportSearch, setReportSearch] = useState('');
  const [recentKeys, setRecentKeys] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(saved) ? saved.slice(0, 4) : [];
    } catch {
      return [];
    }
  });

  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  const [reportData, setReportData] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState(null);

  // Filters
  const [preset, setPreset] = useState('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [branchId, setBranchId] = useState(selectedBranch || 'ALL');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [membershipStatus, setMembershipStatus] = useState('ALL');
  const [trainerId, setTrainerId] = useState('ALL');
  const [planId, setPlanId] = useState('ALL');
  const [paymentMethod, setPaymentMethod] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [actorUserId, setActorUserId] = useState('ALL');
  const [actorRole, setActorRole] = useState('ALL');
  const [auditModule, setAuditModule] = useState('ALL');
  const [auditAction, setAuditAction] = useState('ALL');
  const [outcome, setOutcome] = useState('ALL');
  const [sensitiveOnly, setSensitiveOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);

  const [trainers, setTrainers] = useState([]);
  const [plans, setPlans] = useState([]);
  const [auditFacets, setAuditFacets] = useState({ employees: [], modules: [], actions: [] });
  const [selectedActivity, setSelectedActivity] = useState(null);

  const isAuditReport = AUDIT_KEYS.has(activeCategory);

  useEffect(() => {
    setActiveCategory(initialCategory);
    setPage(1);
    setSearch('');
    setStatus('ALL');
    setMembershipStatus('ALL');
    setTrainerId('ALL');
    setPlanId('ALL');
    setPaymentMethod('ALL');
    setCategoryFilter('ALL');
    setSourceFilter('ALL');
    setActorUserId('ALL');
    setActorRole('ALL');
    setAuditModule('ALL');
    setAuditAction('ALL');
    setOutcome('ALL');
    setSensitiveOnly(false);
  }, [initialCategory]);

  useEffect(() => {
    setBranchId(selectedBranch || 'ALL');
    setPage(1);
  }, [selectedBranch]);

  useEffect(() => {
    Promise.all([
      adminService.getTrainers().catch(() => ({ trainers: [] })),
      adminService.getMembershipPlans().catch(() => ({ plans: [] })),
    ]).then(([tRes, pRes]) => {
      setTrainers(tRes.trainers || []);
      setPlans(pRes.plans || []);
    });
  }, []);

  useEffect(() => {
    if (!isAuditReport) return;
    reportService
      .getAuditFacets()
      .then((res) => setAuditFacets({ employees: res.employees || [], modules: res.modules || [], actions: res.actions || [] }))
      .catch(() => {});
  }, [isAuditReport]);

  const fetchSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const res = await reportService.getSummary({ branchId });
      setSummary(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSummaryLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const fetchCategoryReport = useCallback(async () => {
    if (!activeCategory) return;
    setReportLoading(true);
    setError(null);
    const params = {
      preset,
      ...(preset === 'custom' && customFrom ? { from: customFrom } : {}),
      ...(preset === 'custom' && customTo ? { to: customTo } : {}),
      branchId,
      search,
      status,
      membershipStatus,
      trainerId,
      planId,
      paymentMethod,
      category: categoryFilter,
      source: sourceFilter,
      actorUserId,
      actorRole,
      module: auditModule,
      action: auditAction,
      outcome,
      ...(sensitiveOnly ? { sensitiveOnly: 'true' } : {}),
      sortOrder,
      page,
      limit: 25,
    };

    try {
      const loaders = {
        members: reportService.getMembersReport,
        memberships: reportService.getMembershipsReport,
        attendance: reportService.getAttendanceReport,
        revenue: reportService.getRevenueReport,
        payments: reportService.getPaymentsReport,
        expenses: reportService.getExpensesReport,
        trainers: reportService.getTrainersReport,
        leads: reportService.getLeadsReport,
        branches: reportService.getBranchesReport,
        audit: reportService.getAuditEvents,
        'member-modifications': reportService.getMemberModifications,
        'membership-modifications': reportService.getMembershipModifications,
        'membership-extensions': reportService.getMembershipExtensions,
        'member-deletions': reportService.getMemberDeletions,
        'plan-changes': reportService.getMembershipPlanChanges,
        upgrades: reportService.getUpgradesReport,
      };
      const fn = loaders[activeCategory];
      if (fn) {
        const res = await fn.call(reportService, params);
        setReportData(res);
      }
    } catch (err) {
      setError(err.message || 'Failed to load report');
      setReportData(null);
    } finally {
      setReportLoading(false);
    }
  }, [
    activeCategory,
    preset,
    customFrom,
    customTo,
    branchId,
    search,
    status,
    membershipStatus,
    trainerId,
    planId,
    paymentMethod,
    categoryFilter,
    sourceFilter,
    actorUserId,
    actorRole,
    auditModule,
    auditAction,
    outcome,
    sensitiveOnly,
    sortOrder,
    page,
  ]);

  useEffect(() => {
    if (activeCategory) fetchCategoryReport();
  }, [activeCategory, fetchCategoryReport]);

  const selectCategory = (catKey) => {
    if (catKey) {
      const updated = [catKey, ...recentKeys.filter((k) => k !== catKey)].slice(0, 4);
      setRecentKeys(updated);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
    }
    if (onNavigate) {
      onNavigate(catKey ? `/admin/reports/${catKey}` : '/admin/reports');
    } else {
      setActiveCategory(catKey);
    }
  };

  const resetFilters = () => {
    setPreset('this_month');
    setCustomFrom('');
    setCustomTo('');
    setBranchId(selectedBranch || 'ALL');
    setSearch('');
    setStatus('ALL');
    setMembershipStatus('ALL');
    setTrainerId('ALL');
    setPlanId('ALL');
    setPaymentMethod('ALL');
    setCategoryFilter('ALL');
    setSourceFilter('ALL');
    setActorUserId('ALL');
    setActorRole('ALL');
    setAuditModule('ALL');
    setAuditAction('ALL');
    setOutcome('ALL');
    setSensitiveOnly(false);
    setSortOrder('desc');
    setPage(1);
  };

  const filteredGroups = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    if (!q) return REPORT_GROUPS;
    return REPORT_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.desc.toLowerCase().includes(q) ||
          g.title.toLowerCase().includes(q)
      ),
    })).filter((g) => g.items.length > 0);
  }, [reportSearch]);

  const getCategoryMeta = () => {
    if (!reportData || !activeCategory) return { kpis: [], columns: [], charts: [] };
    const k = reportData.kpis || {};
    const c = reportData.charts || {};

    if (isAuditReport) {
      return {
        kpis: [
          { label: 'Total activities', value: k.totalActivities ?? 0 },
          { label: 'Unique employees', value: k.uniqueActors ?? 0 },
          { label: 'Member modifications', value: k.memberModifications ?? 0 },
          { label: 'Membership modifications', value: k.membershipModifications ?? 0 },
          { label: 'Extensions', value: k.membershipExtensions ?? 0 },
          { label: 'Deletions', value: k.deletions ?? 0 },
          { label: 'Financial adjustments', value: k.financialAdjustments ?? 0 },
          { label: 'Sensitive actions', value: k.sensitiveActions ?? 0 },
        ],
        charts: [],
        columns: [
          { key: 'timestamp', label: 'Date & time', accessor: (r) => fmtDateTime(r.timestamp) },
          { key: 'actorName', label: 'Performed by' },
          { key: 'actorRole', label: 'Role' },
          { key: 'action', label: 'Action', accessor: (r) => humanAction(r.action) },
          { key: 'affectedRecord', label: 'Affected record' },
          { key: 'branch', label: 'Branch' },
          { key: 'changeSummary', label: 'Change summary' },
          { key: 'reason', label: 'Reason', accessor: (r) => r.reason || '—' },
          {
            key: 'severity',
            label: 'Severity',
            render: (r) => (
              <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${severityClass(r.severity)}`}>
                {r.severity}
              </span>
            ),
            accessor: (r) => r.severity,
          },
          {
            key: 'actions',
            label: '',
            exportIgnore: true,
            render: (r) => (
              <button
                type="button"
                onClick={() => setSelectedActivity(r)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-elevated)] hover:bg-slate-200 border border-[var(--border-primary)] cursor-pointer"
              >
                <Eye className="w-3 h-3" /> Details
              </button>
            ),
          },
        ],
      };
    }

    switch (activeCategory) {
      case 'members':
        return {
          kpis: [
            { label: 'Total members', value: k.totalClients ?? 0 },
            { label: 'Active accounts', value: k.activeClients ?? 0 },
            { label: 'New registrations', value: k.newRegistrations ?? 0 },
            { label: 'Active membership', value: k.withActiveMembership ?? 0 },
            { label: 'Expired membership', value: k.withExpiredMembership ?? 0 },
            { label: 'No membership', value: k.withoutMembership ?? 0 },
          ],
          charts: [
            <TrendAreaChart key="t" title="Registration Trend" data={c.registrationTrend} />,
            <ComparisonBarChart key="b" title="Branch-wise Members" data={c.branchBreakdown} />,
          ],
          columns: [
            { key: 'clientId', label: 'Member ID' },
            { key: 'name', label: 'Member' },
            { key: 'phone', label: 'Phone' },
            { key: 'branch', label: 'Branch' },
            { key: 'membershipStatus', label: 'Membership' },
            { key: 'planName', label: 'Plan' },
            { key: 'trainer', label: 'Trainer' },
            { key: 'accountStatus', label: 'Account' },
            { key: 'joinedAt', label: 'Joined', accessor: (r) => fmtDate(r.joinedAt) },
          ],
        };
      case 'memberships':
        return {
          kpis: [
            { label: 'Total memberships', value: k.totalMemberships ?? 0 },
            { label: 'Active', value: k.activeMemberships ?? 0 },
            { label: 'Expiring (7d)', value: k.expiringSoon ?? 0 },
            { label: 'Expired', value: k.expiredMemberships ?? 0 },
            { label: 'Pending payment', value: k.pendingMemberships ?? 0 },
            { label: 'New / Renewed', value: `${k.newInPeriod ?? 0} / ${k.renewedInPeriod ?? 0}` },
          ],
          charts: [
            <DistributionDonutChart key="p" title="Plan Distribution" data={c.planDistribution} />,
            <ComparisonBarChart key="b" title="Branch-wise Memberships" data={c.branchBreakdown} />,
            <TrendAreaChart key="e" title="Expiry Trend" data={c.expiryTrend} />,
          ],
          columns: [
            { key: 'clientId', label: 'Member ID' },
            { key: 'clientName', label: 'Member' },
            { key: 'planName', label: 'Plan' },
            { key: 'branch', label: 'Branch' },
            { key: 'status', label: 'Status' },
            { key: 'paymentStatus', label: 'Payment' },
            { key: 'amount', label: 'Amount', accessor: (r) => fmtMoney(r.amount) },
            { key: 'paidAmount', label: 'Paid', accessor: (r) => fmtMoney(r.paidAmount) },
            { key: 'startDate', label: 'Start', accessor: (r) => fmtDate(r.startDate) },
            { key: 'expiryDate', label: 'Expiry', accessor: (r) => fmtDate(r.expiryDate) },
          ],
        };
      case 'upgrades':
        return {
          kpis: [
            { label: 'Total upgrades', value: k.totalUpgrades ?? 0 },
            { label: 'Scheduled', value: k.scheduledUpgrades ?? 0 },
            { label: 'Immediate', value: k.immediateUpgrades ?? 0 },
            { label: 'Upcoming', value: k.upcomingCount ?? 0 },
            { label: 'Completed', value: k.completedCount ?? 0 },
            { label: 'Cancelled', value: k.cancelledCount ?? 0 },
            { label: 'Transaction value', value: fmtMoney(k.totalTransactionValue) },
            { label: 'Credit applied', value: fmtMoney(k.totalCreditApplied) },
            { label: 'Collected', value: fmtMoney(k.totalAmountCollected) },
          ],
          charts: [],
          columns: [
            { key: 'memberDisplayId', label: 'Member ID' },
            { key: 'memberName', label: 'Member' },
            { key: 'previousPlanName', label: 'Previous plan' },
            { key: 'newPlanName', label: 'Upgraded plan' },
            { key: 'upgradeType', label: 'Type' },
            { key: 'upgradeDate', label: 'Upgrade date', accessor: (r) => fmtDate(r.upgradeDate) },
            { key: 'effectiveDate', label: 'Effective date', accessor: (r) => fmtDate(r.effectiveDate) },
            { key: 'newExpiryDate', label: 'New expiry', accessor: (r) => fmtDate(r.newExpiryDate) },
            { key: 'newPlanPrice', label: 'Plan price', accessor: (r) => fmtMoney(r.newPlanPrice) },
            { key: 'creditApplied', label: 'Credit', accessor: (r) => fmtMoney(r.creditApplied) },
            { key: 'amountCollected', label: 'Collected', accessor: (r) => fmtMoney(r.amountCollected) },
            { key: 'outstandingAmount', label: 'Balance', accessor: (r) => fmtMoney(r.outstandingAmount) },
            { key: 'status', label: 'Status' },
            { key: 'performedByName', label: 'Performed by' },
            { key: 'branch', label: 'Branch' },
          ],
        };
      case 'attendance':
        return {
          kpis: [
            { label: 'Total check-ins', value: k.totalAttendance ?? 0 },
            { label: 'Today', value: k.todaysAttendance ?? 0 },
            { label: 'This month', value: k.monthlyAttendance ?? 0 },
            { label: 'Unique members', value: k.uniqueAttendees ?? 0 },
            { label: 'Attendance rate', value: `${k.attendancePercentage ?? 0}%` },
            { label: 'Low attendance', value: k.lowAttendanceCount ?? 0 },
          ],
          charts: [
            <TrendAreaChart key="a" title="Daily Check-ins" data={c.dailyTrend} />,
            <ComparisonBarChart key="b" title="Branch Attendance" data={c.branchBreakdown} />,
          ],
          columns: [
            { key: 'date', label: 'Date', accessor: (r) => fmtDate(r.date || r.checkInTime) },
            { key: 'clientId', label: 'Member ID' },
            { key: 'name', label: 'Member', accessor: (r) => r.name || r.clientName || '—' },
            { key: 'branch', label: 'Branch' },
            { key: 'method', label: 'Method' },
            { key: 'status', label: 'Status' },
          ],
        };
      case 'revenue':
        return {
          kpis: [
            { label: 'Gross billed', value: fmtMoney(k.grossRevenue) },
            { label: 'Collected', value: fmtMoney(k.collectedRevenue) },
            { label: 'Pending balance', value: fmtMoney(k.pendingBalance) },
            { label: 'Refunds', value: fmtMoney(k.refunds) },
            { label: 'Expenses', value: fmtMoney(k.totalExpenses) },
            { label: 'Net revenue', value: fmtMoney(k.netRevenue) },
          ],
          charts: [
            <TrendAreaChart key="r" title="Revenue Trend" data={c.revenueTrend || c.dailyTrend} />,
            <DistributionDonutChart key="m" title="Payment Methods" data={c.methodBreakdown || c.paymentMethods} />,
          ],
          columns: [
            { key: 'invoiceNumber', label: 'Invoice #' },
            { key: 'clientName', label: 'Member' },
            { key: 'branch', label: 'Branch' },
            { key: 'totalAmount', label: 'Total', accessor: (r) => fmtMoney(r.totalAmount) },
            { key: 'paidAmount', label: 'Paid', accessor: (r) => fmtMoney(r.paidAmount) },
            { key: 'balanceAmount', label: 'Balance', accessor: (r) => fmtMoney(r.balanceAmount) },
            { key: 'status', label: 'Status' },
            { key: 'invoiceDate', label: 'Date', accessor: (r) => fmtDate(r.invoiceDate) },
          ],
        };
      case 'payments':
        return {
          kpis: [
            { label: 'Total payments', value: k.totalPayments ?? 0 },
            { label: 'Paid count', value: k.paidCount ?? 0 },
            { label: 'Collected', value: fmtMoney(k.paidAmount) },
            { label: 'Refunded', value: fmtMoney(k.refundedAmount) },
            { label: 'Pending count', value: k.pendingCount ?? 0 },
            { label: 'Outstanding', value: fmtMoney(k.outstandingBalances) },
          ],
          charts: [
            <DistributionDonutChart key="pm" title="By Method" data={c.methodBreakdown} />,
            <ComparisonBarChart key="pb" title="By Branch" data={c.branchBreakdown} />,
          ],
          columns: [
            { key: 'transactionId', label: 'Transaction ID' },
            { key: 'clientName', label: 'Member' },
            { key: 'branch', label: 'Branch' },
            { key: 'paymentMethod', label: 'Method' },
            { key: 'amount', label: 'Amount', accessor: (r) => fmtMoney(r.amount) },
            { key: 'status', label: 'Status' },
            { key: 'date', label: 'Date', accessor: (r) => fmtDateTime(r.date) },
          ],
        };
      case 'expenses':
        return {
          kpis: [
            { label: 'Total expenses', value: fmtMoney(k.totalExpenses) },
            { label: 'Records', value: k.expenseCount ?? 0 },
            { label: 'Today', value: fmtMoney(k.dailyExpenses) },
            { label: 'This month', value: fmtMoney(k.monthlyExpenses) },
            { label: 'Top category', value: k.topCategory || 'None' },
          ],
          charts: [
            <DistributionDonutChart key="ec" title="By Category" data={c.categoryBreakdown} />,
            <TrendAreaChart key="et" title="Expense Trend" data={c.dailyTrend || c.expenseTrend} />,
          ],
          columns: [
            { key: 'title', label: 'Expense' },
            { key: 'category', label: 'Category' },
            { key: 'vendor', label: 'Vendor' },
            { key: 'branch', label: 'Branch' },
            { key: 'paymentMethod', label: 'Method' },
            { key: 'amount', label: 'Amount', accessor: (r) => fmtMoney(r.amount) },
            { key: 'expenseDate', label: 'Date', accessor: (r) => fmtDate(r.expenseDate || r.date) },
          ],
        };
      case 'trainers':
        return {
          kpis: [
            { label: 'Total trainers', value: k.totalTrainers ?? 0 },
            { label: 'Active trainers', value: k.activeTrainers ?? 0 },
            { label: 'Assigned clients', value: k.totalAssignedClients ?? 0 },
            { label: 'Completed sessions', value: k.sessionsCompleted ?? 0 },
          ],
          charts: [<ComparisonBarChart key="tb" title="Assigned Clients per Trainer" data={c.workloadComparison} />],
          columns: [
            { key: 'name', label: 'Trainer' },
            { key: 'branch', label: 'Branch' },
            { key: 'assignedClients', label: 'Assigned clients' },
            { key: 'sessionsCompleted', label: 'Completed sessions' },
            { key: 'status', label: 'Status' },
          ],
        };
      case 'leads':
        return {
          kpis: [
            { label: 'Total leads', value: k.totalLeads ?? 0 },
            { label: 'Follow-ups', value: k.followUps ?? 0 },
            { label: 'Converted', value: k.convertedLeads ?? 0 },
            { label: 'Conversion rate', value: `${k.conversionRate ?? 0}%` },
          ],
          charts: [<DistributionDonutChart key="ls" title="Lead Sources" data={c.sourceDistribution} />],
          columns: [
            { key: 'name', label: 'Name' },
            { key: 'phone', label: 'Phone' },
            { key: 'source', label: 'Source' },
            { key: 'branch', label: 'Branch' },
            { key: 'status', label: 'Status' },
            { key: 'createdAt', label: 'Created', accessor: (r) => fmtDate(r.createdAt) },
          ],
        };
      case 'branches':
        return {
          kpis: [
            { label: 'Branches', value: k.totalBranches ?? 0 },
            { label: 'Total members', value: k.totalClients ?? 0 },
            { label: 'Active memberships', value: k.totalActiveMemberships ?? 0 },
            { label: 'Total revenue', value: fmtMoney(k.totalRevenue) },
            { label: 'Total expenses', value: fmtMoney(k.totalExpenses) },
            { label: 'Net revenue', value: fmtMoney(k.totalNetRevenue) },
          ],
          charts: [
            <ComparisonBarChart key="br" title="Branch Revenue" data={c.revenueComparison} />,
            <ComparisonBarChart key="bm" title="Branch Active Memberships" data={c.membershipComparison} />,
          ],
          columns: [
            { key: 'branch', label: 'Branch' },
            { key: 'city', label: 'City' },
            { key: 'totalClients', label: 'Members' },
            { key: 'activeMemberships', label: 'Active memberships' },
            { key: 'revenue', label: 'Revenue', accessor: (r) => fmtMoney(r.revenue) },
            { key: 'expenses', label: 'Expenses', accessor: (r) => fmtMoney(r.expenses) },
            { key: 'netRevenue', label: 'Net', accessor: (r) => fmtMoney(r.netRevenue) },
          ],
        };
      default:
        return { kpis: [], columns: [], charts: [] };
    }
  };

  const activeMeta = ALL_REPORTS.find((r) => r.key === activeCategory) || null;
  const { kpis, columns, charts } = getCategoryMeta();
  const exportColumns = columns.filter((c) => !c.exportIgnore);
  const rows = reportData?.table?.rows || reportData?.rows || [];
  const pagination = reportData?.table
    ? {
        page: reportData.table.page || 1,
        limit: reportData.table.limit || 25,
        total: reportData.table.total ?? rows.length,
        totalPages: reportData.table.totalPages || 1,
      }
    : reportData?.pagination || { page: 1, limit: 25, total: rows.length, totalPages: 1 };

  const handleExport = (format) => {
    const title = activeMeta?.label || 'GymOS Report';
    const fileBase = `gymos-${activeCategory || 'report'}-${new Date().toISOString().slice(0, 10)}`;
    if (isAuditReport) {
      reportService.logAuditExport({
        reportKey: activeCategory,
        format,
        rowCount: rows.length,
        filters: { preset, branchId, actorUserId, actorRole, sensitiveOnly },
      });
    }
    if (format === 'CSV') {
      reportService.exportCSV(rows, exportColumns, `${fileBase}.csv`);
    } else if (format === 'EXCEL') {
      reportService.exportExcel(rows, exportColumns, title, `${fileBase}.xls`);
    } else if (format === 'PDF') {
      reportService.exportPDF(
        rows,
        exportColumns,
        title,
        `${DATE_PRESETS.find((p) => p.key === preset)?.label || preset} · ${branchId === 'ALL' ? 'All Branches' : branches.find((b) => b._id === branchId)?.name || 'Branch'}`,
        kpis.slice(0, 4)
      );
    }
  };

  // ── OVERVIEW VIEW ──
  if (!activeCategory) {
    const s = summary?.kpis || summary || {};
    const snapshotMetrics = [
      { label: 'Total members', value: s.totalMembers ?? s.totalClients ?? 0 },
      { label: 'Active memberships', value: s.activeMemberships ?? 0 },
      { label: "Today's attendance", value: s.todayAttendance ?? 0 },
      { label: 'Pending balance', value: fmtMoney(s.pendingBalance ?? 0) },
    ];
    const periodMetrics = [
      { label: 'Monthly revenue', value: fmtMoney(s.monthlyRevenue ?? 0) },
      { label: 'Monthly expenses', value: fmtMoney(s.monthlyExpenses ?? 0) },
      { label: 'Net revenue', value: fmtMoney(s.netRevenue ?? (Number(s.monthlyRevenue || 0) - Number(s.monthlyExpenses || 0))) },
      { label: 'New leads', value: s.newLeads ?? 0 },
    ];
    const recentItems = recentKeys.map((k) => ALL_REPORTS.find((r) => r.key === k)).filter(Boolean);

    return (
      <div className="space-y-6 pb-8">
        {/* Compact Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--border-primary)] pb-4">
          <div>
            <h1 className="text-xl font-semibold text-[var(--text-primary)] tracking-tight">Reports & Analytics</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Operational insights, financial performance, and centralized employee accountability audit trail.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Search reports..."
                className="pl-8 pr-3 py-1.5 w-48 sm:w-56 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] placeholder:text-slate-400 focus:outline-none focus:border-[#F03B2E]"
              />
            </div>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[#F03B2E]"
            >
              <option value="ALL">All branches</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>{b.name || b.city}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={fetchSummary}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary Metrics — Snapshot vs Period-dependent */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Current snapshot</span>
              <span className="text-[11px] text-slate-400">Live state</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {snapshotMetrics.map((m) => (
                <div key={m.label} className="border-l border-[var(--border-primary)] pl-3 first:border-l-0 first:pl-0">
                  <div className="text-[11px] text-[var(--text-muted)]">{m.label}</div>
                  <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                    {summaryLoading ? '—' : m.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Current month performance</span>
              <span className="text-[11px] text-slate-400">Month to date</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {periodMetrics.map((m) => (
                <div key={m.label} className="border-l border-[var(--border-primary)] pl-3 first:border-l-0 first:pl-0">
                  <div className="text-[11px] text-[var(--text-muted)]">{m.label}</div>
                  <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                    {summaryLoading ? '—' : m.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recently Accessed */}
        {recentItems.length > 0 && !reportSearch && (
          <div>
            <h2 className="text-xs font-medium text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Recently accessed
            </h2>
            <div className="flex flex-wrap gap-2">
              {recentItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => selectCategory(item.key)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] hover:border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#F03B2E]" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Categorized Report Directory */}
        <div className="space-y-6">
          {filteredGroups.map((group) => (
            <section key={group.title} className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{group.title}</h2>
                <p className="text-xs text-[var(--text-muted)]">{group.description}</p>
              </div>
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] divide-y divide-[var(--border-secondary)]">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => selectCategory(item.key)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4 text-[#F03B2E]" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2">
                            <span>{item.label}</span>
                            {item.isAudit && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
                                Audit
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate">{item.desc}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  // ── INDIVIDUAL REPORT VIEW ──
  return (
    <div className="space-y-5 pb-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-primary)] pb-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => selectCategory(null)}
            className="mt-0.5 p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-[var(--text-secondary)] cursor-pointer"
            aria-label="Back to reports overview"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">
              {activeMeta?.label || 'Report'}
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{activeMeta?.desc}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button
            type="button"
            onClick={fetchCategoryReport}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reportLoading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => handleExport('CSV')}
            disabled={!rows.length}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('EXCEL')}
            disabled={!rows.length}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('PDF')}
            disabled={!rows.length}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F03B2E] hover:bg-[#DC2626] text-xs font-medium text-white disabled:opacity-40 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> PDF
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search..."
            className="pl-8 pr-3 py-1.5 w-44 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] placeholder:text-slate-400 focus:outline-none focus:border-[#F03B2E]"
          />
        </div>
        <select
          value={preset}
          onChange={(e) => { setPreset(e.target.value); setPage(1); }}
          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
        >
          {DATE_PRESETS.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
        {preset === 'custom' && (
          <>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => { setCustomFrom(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
            />
            <input
              type="date"
              value={customTo}
              onChange={(e) => { setCustomTo(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
            />
          </>
        )}
        <select
          value={branchId}
          onChange={(e) => { setBranchId(e.target.value); setPage(1); }}
          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All branches</option>
          {branches.map((b) => (
            <option key={b._id} value={b._id}>{b.name || b.city}</option>
          ))}
        </select>

        {isAuditReport && (
          <>
            <select
              value={actorUserId}
              onChange={(e) => { setActorUserId(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All employees</option>
              {auditFacets.employees.map((emp) => (
                <option key={emp.id} value={emp.id}>{emp.name} ({emp.role})</option>
              ))}
            </select>
            <select
              value={actorRole}
              onChange={(e) => { setActorRole(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All roles</option>
              <option value="GYM_OWNER">Owner</option>
              <option value="ADMIN">Admin</option>
              <option value="BRANCH_MANAGER">Branch Manager</option>
              <option value="RECEPTIONIST">Receptionist</option>
              <option value="ACCOUNTANT">Accountant</option>
              <option value="TRAINER">Trainer</option>
            </select>
            <select
              value={outcome}
              onChange={(e) => { setOutcome(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">All outcomes</option>
              <option value="SUCCESS">Success</option>
              <option value="FAILED">Failed</option>
            </select>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={sensitiveOnly}
                onChange={(e) => { setSensitiveOnly(e.target.checked); setPage(1); }}
              />
              Sensitive only
            </label>
          </>
        )}

        {activeCategory === 'memberships' && (
          <select
            value={planId}
            onChange={(e) => { setPlanId(e.target.value); setPage(1); }}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All plans</option>
            {plans.map((p) => (
              <option key={p._id} value={p._id}>{p.name}</option>
            ))}
          </select>
        )}

        {activeCategory === 'payments' && (
          <select
            value={paymentMethod}
            onChange={(e) => { setPaymentMethod(e.target.value); setPage(1); }}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
          </select>
        )}

        {activeCategory === 'members' && (
          <select
            value={trainerId}
            onChange={(e) => { setTrainerId(e.target.value); setPage(1); }}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All trainers</option>
            {trainers.map((t) => (
              <option key={t._id} value={t.userId?._id || t._id}>{t.userId?.name || t.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Strip */}
      {kpis.length > 0 && (
        <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="border-l border-[var(--border-primary)] pl-3 first:border-l-0 first:pl-0">
              <div className="text-[11px] text-[var(--text-muted)] truncate">{kpi.label}</div>
              <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">{kpi.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Charts */}
      {charts.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {charts}
        </div>
      )}

      {/* Data Table */}
      <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)]">
              <tr>
                {columns.map((col) => (
                  <th key={col.key} className="px-3.5 py-2.5 font-medium text-[var(--text-secondary)] whitespace-nowrap">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-secondary)]">
              {reportLoading ? (
                <tr>
                  <td colSpan={columns.length || 1} className="px-4 py-10 text-center text-[var(--text-muted)]">
                    Loading report data...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length || 1} className="px-4 py-10 text-center text-[var(--text-muted)]">
                    No records found for the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr
                    key={row.id || row._id || idx}
                    onClick={isAuditReport ? () => setSelectedActivity(row) : undefined}
                    className={`hover:bg-[var(--bg-hover)] transition-colors ${isAuditReport ? 'cursor-pointer' : ''}`}
                  >
                    {columns.map((col) => (
                      <td key={col.key} className="px-3.5 py-2.5 text-[var(--text-primary)] whitespace-nowrap max-w-[260px] truncate">
                        {col.render
                          ? col.render(row)
                          : typeof col.accessor === 'function'
                          ? col.accessor(row)
                          : row[col.key] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-2.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span>
            Showing {rows.length} of {pagination.total ?? rows.length} records
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded border border-[var(--border-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="tabular-nums">
              Page {pagination.page} of {pagination.totalPages || 1}
            </span>
            <button
              type="button"
              disabled={pagination.page >= (pagination.totalPages || 1)}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded border border-[var(--border-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Activity Details Drawer */}
      <AuditActivityDrawer event={selectedActivity} onClose={() => setSelectedActivity(null)} />
    </div>
  );
}
