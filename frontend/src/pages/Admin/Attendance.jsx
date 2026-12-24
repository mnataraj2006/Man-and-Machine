import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  ArrowDownLeft,
  ArrowUpRight,
  HelpCircle,
  Eye,
  Edit3,
  Link2,
  Cpu,
  Wifi,
  WifiOff,
  RotateCcw,
  RefreshCw,
  CheckCircle2,
  XCircle,
  X,
  Calendar,
  Clock,
  Layers,
  List,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import { useAdmin } from '../../components/Admin/AdminLayout.jsx';
import { useAttendanceNotifications } from '../../context/AttendanceNotificationContext.jsx';
import AttendanceDetailsDrawer from '../../components/Admin/AttendanceDetailsDrawer.jsx';
import AttendanceSessionsView from '../../components/Admin/AttendanceSessionsView.jsx';
import {
  RecordAttendanceModal,
  CorrectAttendanceModal,
  ReconcileUnmappedModal,
} from '../../components/Admin/AttendanceActionModals.jsx';
import {
  formatAttendanceTime,
  formatAttendanceDate,
  getDateInputStrInTz,
  shiftDateStr,
  getAttendanceMethodInfo,
  getRecordStatusBadge,
  getPersonTypeLabel,
  getDeviceConnectionBadge,
  formatRelativeTime,
} from '../../utils/attendanceFormatters.js';

const PREFS_KEY = 'gymos_attendance_prefs';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function savePrefs(next) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export default function Attendance() {
  const navigate = useNavigate();
  const { branches, selectedBranch, user } = useAdmin();
  const { socketConnected } = useAttendanceNotifications();

  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [timeZone, setTimeZone] = useState('Asia/Kolkata');
  const todayStr = useMemo(() => getDateInputStrInTz(new Date(), timeZone), [timeZone]);

  const [searchParams] = useSearchParams();
  // Date & Range state
  const initialDatePreset = useMemo(() => {
    const dp = String(searchParams.get('datePreset') || '').toUpperCase();
    return ['TODAY', 'YESTERDAY', 'LAST_7', 'THIS_MONTH'].includes(dp) ? dp : 'TODAY';
  }, [searchParams]);
  const initialTodayStr = useMemo(() => getDateInputStrInTz(new Date(), 'Asia/Kolkata'), []);
  const [datePreset, setDatePreset] = useState(initialDatePreset); // TODAY | YESTERDAY | LAST_7 | THIS_MONTH | CUSTOM
  const [date, setDate] = useState(() =>
    initialDatePreset === 'YESTERDAY' ? shiftDateStr(initialTodayStr, -1) : initialTodayStr
  );
  const [startDate, setStartDate] = useState(() => {
    if (initialDatePreset === 'LAST_7') return shiftDateStr(initialTodayStr, -6);
    if (initialDatePreset === 'THIS_MONTH') return `${initialTodayStr.slice(0, 7)}-01`;
    return '';
  });
  const [endDate, setEndDate] = useState(() =>
    initialDatePreset === 'LAST_7' || initialDatePreset === 'THIS_MONTH' ? initialTodayStr : ''
  );

  // Tabs & Filters
  const [activeTab, setActiveTab] = useState('ALL'); // ALL | MEMBERS | STAFF | UNMAPPED
  const [branchFilter, setBranchFilter] = useState(selectedBranch || 'ALL');
  const [eventTypeFilter, setEventTypeFilter] = useState(() => {
    const et = String(searchParams.get('eventType') || '').toUpperCase();
    return ['CHECK_IN', 'CHECK_OUT'].includes(et) ? et : 'ALL';
  });
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [deviceFilter, setDeviceFilter] = useState('ALL');
  const [correctionFilter, setCorrectionFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // View Mode & Preferences
  const [viewMode, setViewMode] = useState('EVENTS'); // EVENTS | SESSIONS
  const [liveUpdatesEnabled, setLiveUpdatesEnabled] = useState(true);
  const [use24Hour, setUse24Hour] = useState(Boolean(initialPrefs.use24Hour));
  const [showSeconds, setShowSeconds] = useState(Boolean(initialPrefs.showSeconds));
  const [devicesExpanded, setDevicesExpanded] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(Number(initialPrefs.pageSize) || 25);

  // Data state
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState(null);
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [branchDeviceAvailability, setBranchDeviceAvailability] = useState([]);
  const [bridgeStatus, setBridgeStatus] = useState(null);
  const [devices, setDevices] = useState([]);

  // Sessions state
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState(null);
  const [sessionsData, setSessionsData] = useState([]);

  // Export & Toast
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);

  // Modals & Drawer
  const [detailsDrawer, setDetailsDrawer] = useState({ open: false, record: null });
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [correctModal, setCorrectModal] = useState({ open: false, record: null });
  const [reconcileModal, setReconcileModal] = useState({ open: false, record: null });

  const abortRef = useRef(null);
  const isBranchRestricted = Boolean(user?.branchId);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  // Sync topbar branch selector
  useEffect(() => {
    setBranchFilter(selectedBranch || 'ALL');
    setPage(1);
  }, [selectedBranch]);

  // Persist display preferences
  useEffect(() => {
    savePrefs({ use24Hour, showSeconds, pageSize });
  }, [use24Hour, showSeconds, pageSize]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Build query params for API calls
  const queryParams = useMemo(() => {
    const params = {
      branchId: branchFilter,
      tab: activeTab,
      page,
      limit: pageSize,
    };
    if (datePreset === 'CUSTOM' || datePreset === 'LAST_7' || datePreset === 'THIS_MONTH') {
      params.startDate = startDate || date;
      params.endDate = endDate || date;
    } else {
      params.date = date;
    }
    if (eventTypeFilter !== 'ALL') params.eventType = eventTypeFilter;
    if (sourceFilter !== 'ALL') params.source = sourceFilter;
    if (deviceFilter !== 'ALL') params.deviceId = deviceFilter;
    if (correctionFilter !== 'ALL') params.correctionStatus = correctionFilter;
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [
    branchFilter,
    activeTab,
    page,
    pageSize,
    datePreset,
    date,
    startDate,
    endDate,
    eventTypeFilter,
    sourceFilter,
    deviceFilter,
    correctionFilter,
    debouncedSearch,
  ]);

  const fetchAttendance = useCallback(
    async ({ silent = false } = {}) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      if (!silent) {
        setLoading(true);
        setApiError(null);
      }

      try {
        const res = await adminService.getAttendance(queryParams, { signal: controller.signal });
        if (controller.signal.aborted) return;

        if (res.timezone) setTimeZone(res.timezone);
        setRecords(res.records || []);
        setSummary(res.summary || null);
        setPagination(res.pagination || { page, limit: pageSize, total: (res.records || []).length, totalPages: 1 });
        setBranchDeviceAvailability(res.branchDeviceAvailability || []);
        setBridgeStatus(res.bridgeStatus || null);
        setDevices(res.devices || []);
        setApiError(null);
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (!silent) {
          setApiError(err.message || 'Unable to load attendance records.');
        }
      } finally {
        if (!controller.signal.aborted && !silent) {
          setLoading(false);
        }
      }
    },
    [queryParams, page, pageSize]
  );

  useEffect(() => {
    fetchAttendance();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchAttendance]);

  // Fetch derived sessions only when Sessions view is active
  const fetchSessions = useCallback(async () => {
    if (viewMode !== 'SESSIONS') return;
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const { page: _p, limit: _l, ...sessionParams } = queryParams;
      const res = await adminService.getAttendanceSessions(sessionParams);
      setSessionsData(res.summaries || []);
    } catch (err) {
      setSessionsError(err.message || 'Failed to load attendance sessions.');
    } finally {
      setSessionsLoading(false);
    }
  }, [viewMode, queryParams]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  // Live Updates: only auto-refresh when viewing today's date scope
  const viewingIncludesToday = useMemo(() => {
    if (datePreset === 'TODAY') return date === todayStr;
    if (datePreset === 'YESTERDAY') return false;
    const s = startDate || date;
    const e = endDate || date;
    return s <= todayStr && e >= todayStr;
  }, [datePreset, date, startDate, endDate, todayStr]);

  useEffect(() => {
    const onLiveAttendance = (event) => {
      if (!liveUpdatesEnabled || !viewingIncludesToday) return;
      const detail = event?.detail;
      if (branchFilter !== 'ALL' && detail?.branchId && String(detail.branchId) !== String(branchFilter)) {
        return;
      }
      fetchAttendance({ silent: true });
      if (viewMode === 'SESSIONS') fetchSessions();
    };
    window.addEventListener('mm:attendance-updated', onLiveAttendance);
    return () => window.removeEventListener('mm:attendance-updated', onLiveAttendance);
  }, [liveUpdatesEnabled, viewingIncludesToday, branchFilter, fetchAttendance, fetchSessions, viewMode]);

  // Date preset handlers
  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    setPage(1);
    if (preset === 'TODAY') {
      setDate(todayStr);
      setStartDate('');
      setEndDate('');
    } else if (preset === 'YESTERDAY') {
      setDate(shiftDateStr(todayStr, -1));
      setStartDate('');
      setEndDate('');
    } else if (preset === 'LAST_7') {
      setStartDate(shiftDateStr(todayStr, -6));
      setEndDate(todayStr);
    } else if (preset === 'THIS_MONTH') {
      setStartDate(`${todayStr.slice(0, 7)}-01`);
      setEndDate(todayStr);
    } else if (preset === 'CUSTOM') {
      setStartDate(startDate || date);
      setEndDate(endDate || date);
    }
  };

  const handleStepDay = (delta) => {
    const base = datePreset === 'CUSTOM' || datePreset === 'LAST_7' || datePreset === 'THIS_MONTH' ? todayStr : date;
    const next = shiftDateStr(base, delta);
    setDatePreset(next === todayStr ? 'TODAY' : next === shiftDateStr(todayStr, -1) ? 'YESTERDAY' : 'SINGLE');
    setDate(next);
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await adminService.exportAttendanceCsv(queryParams);
      showToast('Attendance CSV exported.');
    } catch (err) {
      showToast(err.message || 'Failed to export attendance CSV.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const clearAllFilters = () => {
    setActiveTab('ALL');
    setEventTypeFilter('ALL');
    setSourceFilter('ALL');
    setDeviceFilter('ALL');
    setCorrectionFilter('ALL');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  };

  const hasActiveFilters =
    activeTab !== 'ALL' ||
    eventTypeFilter !== 'ALL' ||
    sourceFilter !== 'ALL' ||
    deviceFilter !== 'ALL' ||
    correctionFilter !== 'ALL' ||
    Boolean(debouncedSearch);

  const timeOpts = { timeZone, use24Hour, showSeconds };
  const isSingleDay = datePreset === 'TODAY' || datePreset === 'YESTERDAY' || datePreset === 'SINGLE';
  const scopeLabel = isSingleDay && date === todayStr ? 'Today' : isSingleDay ? formatAttendanceDate(date, { timeZone }) : 'Selected Range';

  const summaryItems = [
    {
      key: 'CHECK_IN',
      label: isSingleDay && date === todayStr ? "Today's Check-ins" : 'Check-ins',
      value: apiError ? null : summary?.checkIns,
      cls: 'text-emerald-700',
      active: eventTypeFilter === 'CHECK_IN',
      onClick: () => {
        setEventTypeFilter((prev) => (prev === 'CHECK_IN' ? 'ALL' : 'CHECK_IN'));
        setPage(1);
      },
    },
    {
      key: 'CHECK_OUT',
      label: isSingleDay && date === todayStr ? "Today's Check-outs" : 'Check-outs',
      value: apiError ? null : summary?.checkOuts,
      cls: 'text-amber-700',
      active: eventTypeFilter === 'CHECK_OUT',
      onClick: () => {
        setEventTypeFilter((prev) => (prev === 'CHECK_OUT' ? 'ALL' : 'CHECK_OUT'));
        setPage(1);
      },
    },
    {
      key: 'MEMBERS',
      label: isSingleDay && date === todayStr ? 'Unique Members Today' : 'Unique Members',
      value: apiError ? null : summary?.uniqueMembers,
      cls: 'text-slate-900',
      active: activeTab === 'MEMBERS',
      onClick: () => {
        setActiveTab((prev) => (prev === 'MEMBERS' ? 'ALL' : 'MEMBERS'));
        setPage(1);
      },
    },
    {
      key: 'STAFF',
      label: isSingleDay && date === todayStr ? 'Staff Attendance Today' : 'Unique Staff',
      value: apiError ? null : summary?.uniqueStaff,
      cls: 'text-slate-900',
      active: activeTab === 'STAFF',
      onClick: () => {
        setActiveTab((prev) => (prev === 'STAFF' ? 'ALL' : 'STAFF'));
        setPage(1);
      },
    },
    {
      key: 'MONTH',
      label: 'Attendance This Month',
      value: apiError ? null : summary?.monthTotal,
      cls: 'text-slate-900',
      active: false,
      onClick: () => applyDatePreset('THIS_MONTH'),
    },
  ];

  const tabs = [
    { key: 'ALL', label: 'All Attendance', count: summary?.tabCounts?.all },
    { key: 'MEMBERS', label: 'Members', count: summary?.tabCounts?.members },
    { key: 'STAFF', label: 'Staff', count: summary?.tabCounts?.staff },
    { key: 'UNMAPPED', label: 'Unmapped Events', count: summary?.tabCounts?.unmapped },
  ];

  const handleViewProfile = (rec) => {
    setDetailsDrawer({ open: false, record: null });
    if (rec.personType === 'EMPLOYEE' && rec.employeeId?._id) {
      navigate(`/admin/employees/${rec.employeeId._id}`);
    } else if (rec.personType === 'TRAINER') {
      navigate('/admin/trainers');
    } else {
      navigate('/admin/clients');
    }
  };

  const handleViewHistory = (rec) => {
    setDetailsDrawer({ open: false, record: null });
    const query = rec.personCode || rec.personName || rec.biometricUserId || '';
    if (query) {
      setSearchInput(query);
      setDebouncedSearch(query);
      applyDatePreset('THIS_MONTH');
    }
  };

  const isLiveFunctional = Boolean(socketConnected && liveUpdatesEnabled);

  return (
    <div
      className="bg-white text-slate-900 rounded-xl border border-slate-200 shadow-sm overflow-hidden min-w-0"
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-[14px] font-medium ${
            toast.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Page Header */}
      <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-slate-900 leading-tight">
                Attendance
              </h1>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[13px] font-medium bg-slate-100 text-slate-700">
                {scopeLabel}
              </span>
              <button
                type="button"
                onClick={() => setLiveUpdatesEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[13px] font-medium border transition-colors cursor-pointer ${
                  isLiveFunctional
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
                title={
                  !liveUpdatesEnabled
                    ? 'Live updates paused'
                    : socketConnected
                      ? 'Live real-time updates connected'
                      : 'Real-time connection offline'
                }
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isLiveFunctional ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                {isLiveFunctional ? 'Live' : liveUpdatesEnabled ? 'Connecting...' : 'Live Paused'}
              </button>
            </div>
            <p className="mt-1 text-[14px] text-slate-600 leading-relaxed">
              Monitor member and staff check-ins, check-outs, and daily gym activity.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-slate-500" />
              {exporting ? 'Exporting...' : 'Export CSV'}
            </button>

            <button
              type="button"
              onClick={() => setRecordModalOpen(true)}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Record Attendance
            </button>
          </div>
        </div>

        {/* 2. Compact Horizontal Summary Strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/60 overflow-hidden">
          {summaryItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`px-4 py-3 text-left transition-colors cursor-pointer ${
                item.active ? 'bg-white ring-1 ring-inset ring-[#D62E1F]' : 'hover:bg-white'
              }`}
            >
              <div className="text-[13px] font-medium text-slate-500">{item.label}</div>
              <div className={`mt-0.5 text-[26px] font-semibold leading-tight ${item.cls}`}>
                {loading && item.value === undefined
                  ? '—'
                  : item.value === null || item.value === undefined
                    ? '—'
                    : item.value.toLocaleString('en-IN')}
              </div>
            </button>
          ))}
        </div>

        {/* 3. Compact Biometric Device Status Strip */}
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-slate-500" />
                Biometric Devices
              </span>

              {/* GymOS Connect Status */}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${
                  bridgeStatus?.connected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {bridgeStatus?.connected ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-slate-500" />
                )}
                GymOS Connect: {bridgeStatus?.connected ? 'Online' : 'Offline'}
              </span>

              {/* Branch compact badges */}
              {branchDeviceAvailability.slice(0, devicesExpanded ? undefined : 2).map((b) => {
                const inBadge = getDeviceConnectionBadge(b.checkIn?.status, b.checkIn?.configured);
                const outBadge = getDeviceConnectionBadge(b.checkOut?.status, b.checkOut?.configured);
                return (
                  <div
                    key={b.branchId}
                    className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[12px]"
                  >
                    <span className="font-semibold text-slate-800">{b.branchName || 'Branch'}:</span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${inBadge.cls}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${inBadge.dot}`} />
                      Check-in: {inBadge.label}
                    </span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${outBadge.cls}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${outBadge.dot}`} />
                      Check-out: {outBadge.label}
                    </span>
                  </div>
                );
              })}

              {branchDeviceAvailability.length === 0 && (
                <span className="text-slate-500">No biometric devices configured</span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(branchDeviceAvailability.length > 2 || devices.some((d) => d.effectiveStatus !== 'ONLINE')) && (
                <button
                  type="button"
                  onClick={() => setDevicesExpanded((v) => !v)}
                  className="text-[13px] font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  {devicesExpanded ? 'Hide Details' : 'Device Details'}
                  {devicesExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/admin/biometric')}
                className="text-[13px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
              >
                Manage Devices
              </button>
            </div>
          </div>

          {/* Expandable Device Details */}
          {devicesExpanded && devices.length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {devices.map((d) => {
                const badge = getDeviceConnectionBadge(d.effectiveStatus, d.isActive);
                return (
                  <div key={d._id} className="p-2.5 rounded-lg bg-white border border-slate-200 text-[13px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 truncate">{d.deviceName}</span>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-[12px] text-slate-500 flex items-center justify-between">
                      <span>{d.branchName || 'Branch'} • {d.devicePurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in'}</span>
                      <span>Last seen: {formatRelativeTime(d.lastSeenAt)}</span>
                    </div>
                    {d.effectiveStatus !== 'ONLINE' && (d.lastAdmsError || d.pendingCommandCount > 0) && (
                      <div className="text-[12px] text-red-700">
                        {d.lastAdmsError || `${d.pendingCommandCount} pending sync item(s)`}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 4. View Tabs */}
      <div className="px-5 sm:px-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
        <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.key);
                  setPage(1);
                }}
                className={`px-3.5 py-3 text-[14px] font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'border-[#D62E1F] text-[#D62E1F] font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && !apiError && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[12px] font-medium ${
                      isActive
                        ? 'bg-red-50 text-[#D62E1F]'
                        : tab.key === 'UNMAPPED' && tab.count > 0
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Events vs Sessions View Toggle */}
        <div className="py-2 flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('EVENTS')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[13px] font-medium transition-colors cursor-pointer ${
              viewMode === 'EVENTS' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Events
          </button>
          <button
            type="button"
            onClick={() => setViewMode('SESSIONS')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[13px] font-medium transition-colors cursor-pointer ${
              viewMode === 'SESSIONS' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Sessions
          </button>
        </div>
      </div>

      {/* 5. Date Navigation & Filters Toolbar */}
      <div className="px-5 sm:px-6 py-3.5 border-b border-slate-200 bg-slate-50/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Date Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => handleStepDay(-1)}
                className="p-2 text-slate-600 hover:bg-slate-50 border-r border-slate-200 cursor-pointer"
                title="Previous day"
                aria-label="Previous day"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                value={datePreset === 'CUSTOM' || datePreset === 'LAST_7' || datePreset === 'THIS_MONTH' ? endDate || date : date}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  setDate(val);
                  setDatePreset(val === todayStr ? 'TODAY' : 'SINGLE');
                  setStartDate('');
                  setEndDate('');
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-[14px] text-slate-900 bg-white focus:outline-none cursor-pointer"
              />
              <button
                type="button"
                onClick={() => handleStepDay(1)}
                className="p-2 text-slate-600 hover:bg-slate-50 border-l border-slate-200 cursor-pointer"
                title="Next day"
                aria-label="Next day"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => applyDatePreset('TODAY')}
              className={`px-3 py-1.5 rounded-lg text-[13px] font-medium border transition-colors cursor-pointer ${
                datePreset === 'TODAY'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Today
            </button>

            <select
              value={datePreset}
              onChange={(e) => applyDatePreset(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 focus:outline-none focus:border-[#D62E1F] cursor-pointer"
              aria-label="Date range preset"
            >
              <option value="TODAY">Today</option>
              <option value="YESTERDAY">Yesterday</option>
              <option value="LAST_7">Last 7 Days</option>
              <option value="THIS_MONTH">This Month</option>
              <option value="CUSTOM">Custom Range</option>
              {datePreset === 'SINGLE' && <option value="SINGLE">Selected Date</option>}
            </select>

            {datePreset === 'CUSTOM' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-900"
                />
                <span className="text-[13px] text-slate-500">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-900"
                />
              </div>
            )}
          </div>

          {/* Search & Primary Filters */}
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
            <div className="relative min-w-[220px] max-w-xs flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, ID, phone, bio ID..."
                className="w-full pl-9 pr-8 py-1.5 rounded-lg border border-slate-300 bg-white text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D62E1F]/25 focus:border-[#D62E1F]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {!isBranchRestricted && branches.length > 1 && (
              <select
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[14px] text-slate-700 focus:outline-none focus:border-[#D62E1F] cursor-pointer"
                aria-label="Filter by branch"
              >
                <option value="ALL">All Branches</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.city || b.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={eventTypeFilter}
              onChange={(e) => {
                setEventTypeFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[14px] text-slate-700 focus:outline-none focus:border-[#D62E1F] cursor-pointer"
              aria-label="Filter by attendance event"
            >
              <option value="ALL">All Events</option>
              <option value="CHECK_IN">Check-in</option>
              <option value="CHECK_OUT">Check-out</option>
            </select>

            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[13px] font-medium cursor-pointer ${
                showAdvancedFilters || sourceFilter !== 'ALL' || deviceFilter !== 'ALL' || correctionFilter !== 'ALL'
                  ? 'border-[#D62E1F] text-[#D62E1F] bg-red-50/40'
                  : 'border-slate-300 text-slate-700 bg-white hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Filters */}
        {showAdvancedFilters && (
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-700"
              >
                <option value="ALL">All Methods</option>
                <option value="BIOMETRIC_ADMS">Biometric</option>
                <option value="ADMIN_MANUAL">Manual</option>
                <option value="QR">QR Scan</option>
              </select>

              <select
                value={deviceFilter}
                onChange={(e) => {
                  setDeviceFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-700"
              >
                <option value="ALL">All Devices</option>
                {devices.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.deviceName}
                  </option>
                ))}
              </select>

              <select
                value={correctionFilter}
                onChange={(e) => {
                  setCorrectionFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-700"
              >
                <option value="ALL">All Record Statuses</option>
                <option value="ORIGINAL">Original</option>
                <option value="MANUAL">Manually Recorded</option>
                <option value="CORRECTED">Corrected</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[#D62E1F] hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear Filters
                </button>
              )}
            </div>

            {/* Time display preferences */}
            <div className="flex items-center gap-4 text-[13px] text-slate-600">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={use24Hour}
                  onChange={(e) => setUse24Hour(e.target.checked)}
                  className="rounded border-slate-300 text-[#D62E1F] focus:ring-[#D62E1F]"
                />
                24-hour time
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSeconds}
                  onChange={(e) => setShowSeconds(e.target.checked)}
                  className="rounded border-slate-300 text-[#D62E1F] focus:ring-[#D62E1F]"
                />
                Show seconds
              </label>
            </div>
          </div>
        )}
      </div>

      {/* 6. Main Content Area */}
      {viewMode === 'SESSIONS' ? (
        <AttendanceSessionsView
          summaries={sessionsData}
          loading={sessionsLoading}
          error={sessionsError}
          timeZone={timeZone}
          use24Hour={use24Hour}
          showSeconds={showSeconds}
          onRetry={fetchSessions}
        />
      ) : apiError ? (
        <div className="px-6 py-14 text-center space-y-3">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-red-50 text-red-600">
            <XCircle className="w-5 h-5" />
          </div>
          <h3 className="text-[16px] font-semibold text-slate-900">Unable to load attendance</h3>
          <p className="text-[14px] text-slate-600 max-w-md mx-auto">{apiError}</p>
          <button
            type="button"
            onClick={() => fetchAttendance()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-medium cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="p-6 space-y-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-14 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : records.length === 0 ? (
        <div className="px-6 py-14 text-center space-y-3">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-slate-100 text-slate-500">
            <Calendar className="w-5 h-5" />
          </div>
          <h3 className="text-[16px] font-semibold text-slate-900">
            {hasActiveFilters ? 'No matching attendance records' : 'No attendance recorded for this date.'}
          </h3>
          <p className="text-[14px] text-slate-500 max-w-md mx-auto">
            {hasActiveFilters
              ? 'Try adjusting your search or clearing active filters to view all attendance events.'
              : 'Member and staff check-ins from biometric devices or manual entries will appear here.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
              >
                Clear Filters
              </button>
            )}
            {date !== todayStr && (
              <button
                type="button"
                onClick={() => applyDatePreset('TODAY')}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
              >
                View Today
              </button>
            )}
            <button
              type="button"
              onClick={() => setRecordModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[14px] font-semibold cursor-pointer"
            >
              Record Attendance
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin/biometric')}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[14px] font-medium cursor-pointer"
            >
              Manage Biometric Devices
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] sticky top-0 z-10">
                <tr className="text-[11px] font-medium text-[var(--text-muted)]">
                  <th className="py-3 px-5">Member / Staff</th>
                  <th className="py-3 px-4">Branch</th>
                  <th className="py-3 px-4">Attendance Event</th>
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-4">Attendance Method</th>
                  <th className="py-3 px-4">Device</th>
                  <th className="py-3 px-4">Record Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-secondary)] text-[13px]">
                {records.map((rec) => {
                  const isUnmapped = rec.isUnmapped || rec.attendanceStatus === 'UNMAPPED_USER' || rec.subjectType === 'UNKNOWN';
                  const displayName = isUnmapped
                    ? `Unmapped ID: ${rec.biometricUserId || 'Unknown'}`
                    : rec.personName || 'Member';
                  const subId = isUnmapped
                    ? 'Needs profile mapping'
                    : [rec.personCode, getPersonTypeLabel(rec.personType || rec.subjectType)].filter(Boolean).join(' • ');
                  const eventTs = rec.eventTime || rec.checkInTime;
                  const methodInfo = getAttendanceMethodInfo(rec);
                  const statusBadge = getRecordStatusBadge(rec);
                  const isCheckOut = rec.eventType === 'CHECK_OUT';
                  const isUnknownDir = rec.eventType === 'UNKNOWN';

                  return (
                    <tr
                      key={rec._id}
                      onClick={() => setDetailsDrawer({ open: true, record: rec })}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          {!isUnmapped && rec.personPhoto ? (
                            <img
                              src={rec.personPhoto}
                              alt={displayName}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div
                              className={`w-9 h-9 rounded-full border flex items-center justify-center font-semibold text-sm shrink-0 ${
                                isUnmapped
                                  ? 'bg-red-50 border-red-200 text-red-700'
                                  : 'bg-red-50 border-red-200 text-[#D62E1F]'
                              }`}
                            >
                              {isUnmapped ? '?' : (displayName[0] || 'M').toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-[15px] font-semibold text-slate-900 leading-snug truncate">
                              {displayName}
                            </div>
                            <div className="text-[13px] text-slate-500 leading-tight truncate">{subId}</div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                        {rec.branchName || rec.branchId?.city || '—'}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[13px] font-medium border ${
                            isCheckOut
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : isUnknownDir
                                ? 'bg-slate-100 text-slate-700 border-slate-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {isCheckOut ? (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          ) : isUnknownDir ? (
                            <HelpCircle className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          )}
                          {isCheckOut ? 'Check-out' : isUnknownDir ? 'Unknown' : 'Check-in'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-[15px] font-semibold text-slate-900 leading-tight">
                          {formatAttendanceTime(eventTs, timeOpts)}
                        </div>
                        <div className="text-[13px] text-slate-500 mt-0.5">
                          {formatAttendanceDate(eventTs, timeOpts)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-[14px] font-medium text-slate-800">{methodInfo.label}</div>
                        {methodInfo.detail && (
                          <div className="text-[12px] text-slate-500">{methodInfo.detail}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                        {rec.deviceName || rec.deviceId?.deviceName || '—'}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                      </td>

                      <td
                        className="py-3.5 px-5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {isUnmapped && (
                            <button
                              type="button"
                              onClick={() => setReconcileModal({ open: true, record: rec })}
                              className="px-2.5 py-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#B82518] text-white text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Map to Profile"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              Map
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailsDrawer({ open: true, record: rec })}
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            title="View Details"
                            aria-label="View attendance details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCorrectModal({ open: true, record: rec })}
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            title="Correct Attendance"
                            aria-label="Correct attendance"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-slate-200">
            {records.map((rec) => {
              const isUnmapped = rec.isUnmapped || rec.attendanceStatus === 'UNMAPPED_USER' || rec.subjectType === 'UNKNOWN';
              const displayName = isUnmapped
                ? `Unmapped ID: ${rec.biometricUserId || 'Unknown'}`
                : rec.personName || 'Member';
              const eventTs = rec.eventTime || rec.checkInTime;
              const isCheckOut = rec.eventType === 'CHECK_OUT';
              const statusBadge = getRecordStatusBadge(rec);

              return (
                <div
                  key={rec._id}
                  onClick={() => setDetailsDrawer({ open: true, record: rec })}
                  className="p-4 space-y-2.5 hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold text-slate-900 truncate">{displayName}</div>
                      <div className="text-[13px] text-slate-500">
                        {rec.branchName || rec.branchId?.city || '—'} • {getPersonTypeLabel(rec.personType || rec.subjectType)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[15px] font-semibold text-slate-900">
                        {formatAttendanceTime(eventTs, timeOpts)}
                      </div>
                      <div className="text-[12px] text-slate-500">{formatAttendanceDate(eventTs, timeOpts)}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-medium border ${
                          isCheckOut
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {isCheckOut ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownLeft className="w-3 h-3" />}
                        {isCheckOut ? 'Check-out' : 'Check-in'}
                      </span>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-medium border ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                    </div>

                    {isUnmapped && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReconcileModal({ open: true, record: rec });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#D62E1F] text-white text-[12px] font-semibold"
                      >
                        Map Profile
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 7. Server-Side Pagination Footer */}
          <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-[13px] text-slate-600">
            <div className="flex items-center gap-3">
              <span>
                Showing{' '}
                <strong className="text-slate-900">
                  {(pagination.page - 1) * pagination.limit + 1}
                </strong>
                –
                <strong className="text-slate-900">
                  {Math.min(pagination.page * pagination.limit, pagination.total)}
                </strong>{' '}
                of <strong className="text-slate-900">{pagination.total}</strong> records
              </span>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-700 cursor-pointer"
                aria-label="Records per page"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <span className="px-2.5 font-medium text-slate-700">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {/* Details Drawer */}
      <AttendanceDetailsDrawer
        open={detailsDrawer.open}
        record={detailsDrawer.record}
        timeZone={timeZone}
        use24Hour={use24Hour}
        showSeconds={showSeconds}
        onClose={() => setDetailsDrawer({ open: false, record: null })}
        onCorrect={(rec) => {
          setDetailsDrawer({ open: false, record: null });
          setCorrectModal({ open: true, record: rec });
        }}
        onReconcile={(rec) => {
          setDetailsDrawer({ open: false, record: null });
          setReconcileModal({ open: true, record: rec });
        }}
        onViewProfile={handleViewProfile}
        onViewDevice={() => {
          setDetailsDrawer({ open: false, record: null });
          navigate('/admin/biometric');
        }}
        onViewHistory={handleViewHistory}
      />

      {/* Record Attendance Modal */}
      <RecordAttendanceModal
        open={recordModalOpen}
        branches={branches}
        defaultBranchId={branchFilter}
        timeZone={timeZone}
        onClose={() => setRecordModalOpen(false)}
        onSuccess={(msg) => {
          showToast(msg);
          fetchAttendance();
          if (viewMode === 'SESSIONS') fetchSessions();
        }}
      />

      {/* Correct Attendance Modal */}
      <CorrectAttendanceModal
        open={correctModal.open}
        record={correctModal.record}
        timeZone={timeZone}
        onClose={() => setCorrectModal({ open: false, record: null })}
        onSuccess={(msg) => {
          showToast(msg);
          fetchAttendance();
          if (viewMode === 'SESSIONS') fetchSessions();
        }}
      />

      {/* Reconcile Unmapped Event Modal */}
      <ReconcileUnmappedModal
        open={reconcileModal.open}
        record={reconcileModal.record}
        timeZone={timeZone}
        onClose={() => setReconcileModal({ open: false, record: null })}
        onSuccess={(msg) => {
          showToast(msg);
          fetchAttendance();
          if (viewMode === 'SESSIONS') fetchSessions();
        }}
      />
    </div>
  );
}
