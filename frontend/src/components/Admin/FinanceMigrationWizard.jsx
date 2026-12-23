import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Upload,
  Users,
} from 'lucide-react';
import { migrationService } from '../../services/migrationService';

const WIZARD_STEPS = [
  { id: 1, title: 'Upload Files' },
  { id: 2, title: 'Map Financial Fields' },
  { id: 3, title: 'Match Members & Memberships' },
  { id: 4, title: 'Validate Financial Records' },
  { id: 5, title: 'Review & Reconcile' },
  { id: 6, title: 'Confirm & Import' },
  { id: 7, title: 'Migration Results' },
];

const SOURCE_PLATFORMS = [
  { id: 'OTHER_GYM_SOFTWARE', label: 'Other gym management software' },
  { id: 'EXCEL_SPREADSHEET', label: 'Excel or spreadsheet records' },
  { id: 'CUSTOM_ACCOUNTING', label: 'Custom accounting software' },
  { id: 'GENERIC_SPREADSHEET', label: 'Generic CSV export' },
];

const RECORD_TYPES = [
  { id: 'PAYMENTS', mode: 'PAYMENTS_ONLY', label: 'Payments' },
  { id: 'INVOICES', mode: 'INVOICES_ONLY', label: 'Invoices' },
  { id: 'FINANCIAL_COMBINED', mode: 'COMBINED', label: 'Combined financial records' },
  { id: 'REFUNDS', mode: 'REFUNDS', label: 'Refunds and adjustments' },
];

const DATE_FORMATS = [
  { id: 'AUTO', label: 'Auto-detect (flags ambiguous dates)' },
  { id: 'DD/MM/YYYY', label: 'DD/MM/YYYY (India / UK)' },
  { id: 'MM/DD/YYYY', label: 'MM/DD/YYYY (US)' },
  { id: 'YYYY-MM-DD', label: 'YYYY-MM-DD (ISO)' },
];

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'];

const FIELD_OPTIONS_BY_CATEGORY = {
  PAYMENTS: [
    { key: 'sourcePaymentId', label: 'Original Payment ID', required: false },
    { key: 'transactionRef', label: 'Original Transaction / Receipt Ref', required: false },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', required: true },
    { key: 'memberName', label: 'Member Name (display/assist only)', required: false },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', required: false },
    { key: 'phone', label: 'Member Phone', required: false },
    { key: 'email', label: 'Member Email', required: false },
    { key: 'amount', label: 'Payment Amount', required: true },
    { key: 'paymentDate', label: 'Payment Date & Time', required: true },
    { key: 'paymentMethod', label: 'Payment Method', required: false },
    { key: 'status', label: 'Payment Status', required: false },
    { key: 'sourceInvoiceNumber', label: 'Invoice Reference / No', required: false },
    { key: 'membershipRef', label: 'Membership / Plan Reference', required: false },
    { key: 'branchName', label: 'Branch', required: false },
    { key: 'currency', label: 'Currency', required: false },
    { key: 'refundedAmount', label: 'Refunded Amount', required: false },
    { key: 'description', label: 'Transaction Notes / Particulars', required: false },
  ],
  INVOICES: [
    { key: 'sourceInvoiceId', label: 'Original Invoice ID', required: false },
    { key: 'sourceInvoiceNumber', label: 'Original Invoice Number', required: true },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', required: true },
    { key: 'memberName', label: 'Member Name (display/assist only)', required: false },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', required: false },
    { key: 'phone', label: 'Member Phone', required: false },
    { key: 'email', label: 'Member Email', required: false },
    { key: 'invoiceDate', label: 'Invoice Date', required: true },
    { key: 'dueDate', label: 'Due Date', required: false },
    { key: 'description', label: 'Membership / Service Description', required: false },
    { key: 'subtotal', label: 'Subtotal', required: false },
    { key: 'discountAmount', label: 'Discount Amount', required: false },
    { key: 'taxAmount', label: 'Tax Amount (GST/VAT)', required: false },
    { key: 'totalAmount', label: 'Total Invoice Amount', required: true },
    { key: 'paidAmount', label: 'Paid Amount', required: false },
    { key: 'outstandingAmount', label: 'Outstanding Balance', required: false },
    { key: 'status', label: 'Invoice Status', required: false },
    { key: 'paymentMethod', label: 'Payment Method', required: false },
    { key: 'currency', label: 'Currency', required: false },
    { key: 'branchName', label: 'Branch', required: false },
    { key: 'notes', label: 'Notes', required: false },
  ],
  REFUNDS: [
    { key: 'sourceRefundRef', label: 'Original Refund Reference', required: true },
    { key: 'associatedPaymentRef', label: 'Associated Payment Reference', required: false },
    { key: 'sourceInvoiceNumber', label: 'Associated Invoice Number', required: false },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', required: false },
    { key: 'memberName', label: 'Member Name (display/assist only)', required: false },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', required: false },
    { key: 'phone', label: 'Member Phone', required: false },
    { key: 'refundAmount', label: 'Refund Amount', required: true },
    { key: 'refundDate', label: 'Refund Date', required: true },
    { key: 'refundReason', label: 'Refund Reason', required: false },
    { key: 'status', label: 'Refund Status', required: false },
    { key: 'branchName', label: 'Branch', required: false },
    { key: 'currency', label: 'Currency', required: false },
  ],
  FINANCIAL_COMBINED: [
    { key: 'sourceInvoiceNumber', label: 'Original Invoice Number', required: false },
    { key: 'sourceInvoiceId', label: 'Original Invoice ID', required: false },
    { key: 'sourcePaymentId', label: 'Original Payment ID', required: false },
    { key: 'transactionRef', label: 'Original Payment / Receipt Ref', required: false },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', required: true },
    { key: 'memberName', label: 'Member Name (display/assist only)', required: false },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', required: false },
    { key: 'phone', label: 'Member Phone', required: false },
    { key: 'email', label: 'Member Email', required: false },
    { key: 'invoiceDate', label: 'Invoice Date', required: false },
    { key: 'dueDate', label: 'Due Date', required: false },
    { key: 'paymentDate', label: 'Payment Date', required: false },
    { key: 'description', label: 'Membership / Service Description', required: false },
    { key: 'subtotal', label: 'Subtotal', required: false },
    { key: 'discountAmount', label: 'Discount Amount', required: false },
    { key: 'taxAmount', label: 'Tax Amount', required: false },
    { key: 'totalAmount', label: 'Total Invoice Amount', required: false },
    { key: 'paidAmount', label: 'Paid / Received Amount', required: false },
    { key: 'outstandingAmount', label: 'Outstanding Balance', required: false },
    { key: 'refundedAmount', label: 'Refunded Amount', required: false },
    { key: 'paymentMethod', label: 'Payment Method', required: false },
    { key: 'status', label: 'Record Status', required: false },
    { key: 'currency', label: 'Currency', required: false },
    { key: 'branchName', label: 'Branch', required: false },
    { key: 'notes', label: 'Notes', required: false },
  ],
};

const fmtMoney = (val, currency = 'INR') => {
  const num = Number(val || 0);
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency || 'INR'} ${num.toFixed(2)}`;
  }
};

export default function FinanceMigrationWizard({
  branches = [],
  sessions = [],
  sessionId = null,
  initialWizardOpen = false,
  onSessionChange,
  onOpenFinanceSession,
  onDownloadTemplate,
  onExitWizard,
}) {
  const fileInputRef = useRef(null);
  const [wizardActive, setWizardActive] = useState(Boolean(sessionId || initialWizardOpen));
  const [step, setStep] = useState(1);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Step 1 state
  const [sessionName, setSessionName] = useState('');
  const [sourcePlatform, setSourcePlatform] = useState('OTHER_GYM_SOFTWARE');
  const [recordCategory, setRecordCategory] = useState('FINANCIAL_COMBINED');
  const [selectedBranchId, setSelectedBranchId] = useState(branches[0]?._id || '');
  const [importAllSheets, setImportAllSheets] = useState(true);
  const [detectedSheets, setDetectedSheets] = useState([]);
  const [dragOver, setDragOver] = useState(false);

  // Step 2 state
  const [activeSourceId, setActiveSourceId] = useState('');
  const [mappings, setMappings] = useState({});
  const [presets, setPresets] = useState([]);
  const [presetName, setPresetName] = useState('');

  // Step 3-5 staging state
  const [stagingRecords, setStagingRecords] = useState([]);
  const [stagingPage, setStagingPage] = useState(1);
  const [stagingTotalPages, setStagingTotalPages] = useState(1);
  const [stagingTotal, setStagingTotal] = useState(0);
  const [stagingCounts, setStagingCounts] = useState({});
  const [stagingSearch, setStagingSearch] = useState('');
  const [stagingFilter, setStagingFilter] = useState('ALL');
  const [dateFormat, setDateFormat] = useState('AUTO');
  const [currency, setCurrency] = useState('INR');

  // Manual member match drawer
  const [matchingRecord, setMatchingRecord] = useState(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState([]);
  const [memberSearchBusy, setMemberSearchBusy] = useState(false);

  // Step 5-7 preview & execution
  const [previewSummary, setPreviewSummary] = useState(null);
  const [confirmNoCharge, setConfirmNoCharge] = useState(false);
  const [resultsTab, setResultsTab] = useState('SUMMARY');
  const [rollbackPreview, setRollbackPreview] = useState(null);

  const financeSessions = useMemo(
    () => (sessions || []).filter((s) => s.migrationType === 'FINANCE'),
    [sessions]
  );

  const loadSession = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await migrationService.getSession(id);
      const s = res.session;
      setSession(s);
      setDateFormat(s.config?.dateFormat || 'AUTO');
      setCurrency(s.config?.currency || 'INR');
      setSourcePlatform(s.config?.sourcePlatform || 'OTHER_GYM_SOFTWARE');
      setSelectedBranchId(s.config?.destinationBranchId || s.branchId || branches[0]?._id || '');
      if (s.columnMappings) setMappings(s.columnMappings);
      if (s.sources?.length > 0 && !activeSourceId) {
        setActiveSourceId(s.sources[0].sourceId);
      }
      if (s.previewSummary) setPreviewSummary(s.previewSummary);
      if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(s.status)) {
        setStep(7);
      } else if (s.currentStep && s.currentStep >= 1 && s.currentStep <= 7) {
        setStep(s.currentStep);
      }
      setWizardActive(true);
    } catch (err) {
      setError(err.message || 'Failed to load financial migration session.');
    } finally {
      setLoading(false);
    }
  }, [activeSourceId, branches]);

  useEffect(() => {
    if (sessionId) {
      loadSession(sessionId);
    }
  }, [sessionId, loadSession]);

  const loadPresets = useCallback(async () => {
    try {
      const res = await migrationService.listPresets();
      setPresets(res.presets || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (wizardActive && step === 2) {
      loadPresets();
    }
  }, [wizardActive, step, loadPresets]);

  const loadStaging = useCallback(async () => {
    if (!session?._id) return;
    setLoading(true);
    try {
      const params = { page: stagingPage, limit: 25 };
      if (stagingSearch.trim()) params.search = stagingSearch.trim();
      if (stagingFilter === 'VALID' || stagingFilter === 'INVALID' || stagingFilter === 'DUPLICATE') {
        params.validationStatus = stagingFilter;
      } else if (['UNMATCHED_MEMBER', 'MANUAL_REVIEW', 'ARCHIVED_MATCH', 'RECONCILIATION_MISMATCH'].includes(stagingFilter)) {
        params.matchStatus = stagingFilter;
      }
      const res = await migrationService.listStagingRecords(session._id, params);
      setStagingRecords(res.records || []);
      setStagingTotalPages(res.totalPages || 1);
      setStagingTotal(res.total || 0);
      setStagingCounts(res.counts || {});
    } catch (err) {
      setError(err.message || 'Failed to load staged financial records.');
    } finally {
      setLoading(false);
    }
  }, [session?._id, stagingPage, stagingSearch, stagingFilter]);

  useEffect(() => {
    if (wizardActive && session?._id && [3, 4, 5, 7].includes(step)) {
      loadStaging();
    }
  }, [wizardActive, session?._id, step, loadStaging]);

  const handleStartNew = () => {
    setSession(null);
    setDetectedSheets([]);
    setMappings({});
    setPreviewSummary(null);
    setConfirmNoCharge(false);
    setRollbackPreview(null);
    setError('');
    setNotice('');
    setStep(1);
    setWizardActive(true);
  };

  const handleFileUpload = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let currentSession = session;
      if (!currentSession) {
        const recLabel = RECORD_TYPES.find((r) => r.id === recordCategory)?.label || 'Financial Records';
        const created = await migrationService.createSession({
          name: sessionName.trim() || `${recLabel} Import — ${new Date().toLocaleDateString('en-IN')}`,
          migrationType: 'FINANCE',
          scenario: 'SOFTWARE_ONLY',
          branchId: selectedBranchId || null,
          sourcePlatform,
          financialImportMode: RECORD_TYPES.find((r) => r.id === recordCategory)?.mode || 'COMBINED',
          currency,
        });
        currentSession = created.session;
        setSession(currentSession);
        if (onSessionChange) onSessionChange(currentSession._id);
      }

      const res = await migrationService.uploadSourceFile(currentSession._id, {
        file,
        category: recordCategory,
        importAllSheets,
      });
      setSession(res.session);
      setDetectedSheets(res.detectedSheets || []);
      if (res.session?.columnMappings) setMappings(res.session.columnMappings);
      if (res.sourceId) setActiveSourceId(res.sourceId);
      setNotice(`Uploaded ${file.name} (${res.rowCount || 0} rows detected).`);
    } catch (err) {
      setError(err.message || 'Failed to upload financial file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMappingsAndRestage = async (nextStep) => {
    if (!session?._id) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(session._id, {
        columnMappings: mappings,
        config: {
          ...session.config,
          dateFormat,
          currency,
          sourcePlatform,
          destinationBranchId: selectedBranchId || session.config?.destinationBranchId,
        },
        currentStep: nextStep,
      });
      await migrationService.restageSession(session._id, {});
      const refreshed = await migrationService.getSession(session._id);
      setSession(refreshed.session);
      setStep(nextStep);
    } catch (err) {
      setError(err.message || 'Failed to save financial field mappings.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreset = async () => {
    if (!presetName.trim() || !activeSourceId) return;
    const src = (session?.sources || []).find((s) => s.sourceId === activeSourceId);
    if (!src) return;
    setBusy(true);
    try {
      await migrationService.savePreset({
        name: presetName.trim(),
        category: src.category,
        mappings: mappings[activeSourceId] || {},
      });
      setPresetName('');
      setNotice('Mapping preset saved for future imports.');
      await loadPresets();
    } catch (err) {
      setError(err.message || 'Failed to save mapping preset.');
    } finally {
      setBusy(false);
    }
  };

  const handleMemberSearch = async (q) => {
    if (!session?._id) return;
    setMemberQuery(q);
    setMemberSearchBusy(true);
    try {
      const res = await migrationService.searchSessionMembers(session._id, q);
      setMemberResults(res.members || []);
    } catch {
      setMemberResults([]);
    } finally {
      setMemberSearchBusy(false);
    }
  };

  const handleResolveRecord = async (recordId, payload) => {
    if (!session?._id) return;
    setBusy(true);
    setError('');
    try {
      await migrationService.resolveConflict(session._id, recordId, payload);
      setMatchingRecord(null);
      await loadStaging();
    } catch (err) {
      setError(err.message || 'Failed to update record.');
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePreview = async (nextStep = 5) => {
    if (!session?._id) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.generatePreview(session._id);
      setPreviewSummary(res.previewSummary);
      if (res.session) setSession(res.session);
      setStep(nextStep);
    } catch (err) {
      setError(err.message || 'Failed to build reconciliation preview.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!session?._id) return;
    if (!confirmNoCharge) {
      setError('Please confirm that this migration imports historical records only and will not charge customers.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await migrationService.updateConfig(session._id, {
        config: { ...session.config, financialConfirmedNoCharge: true },
        currentStep: 7,
      });
      const res = await migrationService.executeSession(session._id, { confirmNoCharge: true });
      if (res.session) setSession(res.session);
      setStep(7);
      setNotice('Historical financial migration completed.');
      await loadStaging();
    } catch (err) {
      setError(err.message || 'Failed to execute financial migration.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!session?._id) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.retryFailedImports(session._id, { retryAllEligible: true });
      if (res.session) setSession(res.session);
      await loadStaging();
      setNotice('Retried eligible failed records.');
    } catch (err) {
      setError(err.message || 'Failed to retry failed records.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewRollback = async () => {
    if (!session?._id) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.previewRollback(session._id);
      setRollbackPreview(res.preview);
    } catch (err) {
      setError(err.message || 'Failed to preview rollback.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRollback = async () => {
    if (!session?._id) return;
    if (!window.confirm('Roll back all unencumbered migrated invoices and payments from this session?')) return;
    setBusy(true);
    setError('');
    try {
      const res = await migrationService.executeRollback(session._id);
      if (res.session) setSession(res.session);
      setRollbackPreview(null);
      setNotice('Financial migration session rolled back safely.');
      await loadStaging();
    } catch (err) {
      setError(err.message || 'Failed to roll back session.');
    } finally {
      setBusy(false);
    }
  };

  // Landing Page when wizard is not active
  if (!wizardActive) {
    const completedCount = financeSessions.filter((s) => s.status === 'COMPLETED').length;
    const totalImported = financeSessions.reduce((acc, s) => acc + (s.progress?.succeeded || 0), 0);
    const pendingCount = financeSessions.filter((s) => !['COMPLETED', 'ROLLED_BACK', 'CANCELLED'].includes(s.status)).length;

    return (
      <div className="space-y-5">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Payments &amp; Invoices Migration</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Import historical payments, invoices, discounts, outstanding balances, and refunds from your previous platform without charging members.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onDownloadTemplate && (
              <button
                type="button"
                onClick={() => onDownloadTemplate('FINANCIAL_COMBINED', 'xlsx')}
                className="px-3 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Template
              </button>
            )}
            <button
              type="button"
              onClick={handleStartNew}
              className="px-3.5 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Start New Migration
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-xs text-[var(--text-muted)]">Imported Financial Records</div>
            <div className="text-xl font-semibold text-[var(--text-primary)] mt-1">{totalImported}</div>
          </div>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-xs text-[var(--text-muted)]">Completed Migrations</div>
            <div className="text-xl font-semibold text-emerald-700 mt-1">{completedCount}</div>
          </div>
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
            <div className="text-xs text-[var(--text-muted)]">Incomplete / Draft Sessions</div>
            <div className="text-xl font-semibold text-amber-700 mt-1">{pendingCount}</div>
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-primary)] flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Payment &amp; Invoice Migration History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Migration Name</th>
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right">Imported</th>
                  <th className="py-2.5 px-3 font-medium text-right">Failed</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {financeSessions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      No payment or invoice migrations yet. Click &ldquo;Start New Migration&rdquo; to begin.
                    </td>
                  </tr>
                ) : (
                  financeSessions.map((s) => (
                    <tr key={s._id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{s.name}</td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">{new Date(s.createdAt).toLocaleDateString('en-IN')}</td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">{s.status}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{s.progress?.succeeded || 0}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-red-700">{s.progress?.failed || 0}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenFinanceSession) onOpenFinanceSession(s._id);
                            loadSession(s._id);
                          }}
                          className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                        >
                          {['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(s.status)
                            ? 'View Results'
                            : 'Resume'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const activeSource = (session?.sources || []).find((s) => s.sourceId === activeSourceId) || session?.sources?.[0];
  const activeFieldOptions = FIELD_OPTIONS_BY_CATEGORY[activeSource?.category] || FIELD_OPTIONS_BY_CATEGORY.FINANCIAL_COMBINED;
  const activeMap = (activeSource && mappings[activeSource.sourceId]) || {};
  const recon = session?.reconciliationReport || {};

  return (
    <div className="space-y-5">
      {/* Header & Stepper */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setWizardActive(false);
                if (onExitWizard) onExitWizard();
              }}
              className="p-1.5 rounded border border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              title="Back to overview"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {session?.name || 'New Payment & Invoice Migration'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Step {step} of {WIZARD_STEPS.length}: {WIZARD_STEPS[step - 1]?.title}
              </p>
            </div>
          </div>
          {onDownloadTemplate && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onDownloadTemplate('PAYMENTS', 'xlsx')}
                className="px-2.5 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" /> Payments Template
              </button>
              <button
                type="button"
                onClick={() => onDownloadTemplate('INVOICES', 'xlsx')}
                className="px-2.5 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" /> Invoices Template
              </button>
              <button
                type="button"
                onClick={() => onDownloadTemplate('REFUNDS', 'xlsx')}
                className="px-2.5 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" /> Refunds Template
              </button>
            </div>
          )}
        </div>

        {/* 7-Step Horizontal Stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-[var(--border-secondary)]">
          {WIZARD_STEPS.map((s) => {
            const done = step > s.id;
            const current = step === s.id;
            return (
              <div
                key={s.id}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-xs ${
                  current
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                    : done
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800'
                      : 'border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-muted)]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0 ${
                    current
                      ? 'bg-[var(--accent-solid)] text-[var(--accent-foreground)]'
                      : done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-[var(--text-secondary)]'
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : s.id}
                </span>
                <span className="truncate">{s.title}</span>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* STEP 1: UPLOAD FILES */}
      {step === 1 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Migration Name</label>
              <input
                type="text"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                placeholder="e.g. 2025 Historical Payments"
                className="w-full px-3 py-2 text-xs border border-[var(--border-primary)] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Source Platform</label>
              <select
                value={sourcePlatform}
                onChange={(e) => setSourcePlatform(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
              >
                {SOURCE_PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Financial Data Type</label>
              <select
                value={recordCategory}
                onChange={(e) => setRecordCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
              >
                {RECORD_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Default Branch</label>
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
              >
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>{b.name}</option>
                ))}
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={importAllSheets}
              onChange={(e) => setImportAllSheets(e.target.checked)}
              className="rounded border-[var(--border-primary)]"
            />
            <span>Automatically detect and import all sheets (Payments, Invoices, Refunds) from Excel workbooks</span>
          </label>

          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer?.files?.[0];
              if (f) handleFileUpload(f);
            }}
            className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
              dragOver ? 'border-[var(--accent-primary)] bg-[var(--bg-elevated)]' : 'border-[var(--border-primary)] bg-[var(--bg-elevated)]/40'
            }`}
          >
            <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Drag and drop your CSV or Excel (.xlsx) financial export here
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Supports payment-only, invoice-only, combined, or multi-sheet workbooks up to 25 MB. Leading zeros in IDs and PINs are preserved.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>{busy ? 'Uploading & Analyzing...' : 'Browse Files'}</span>
            </button>
          </div>

          {session?.sources?.length > 0 && (
            <div className="border border-[var(--border-primary)] rounded-md overflow-hidden">
              <div className="bg-[var(--bg-elevated)] px-3.5 py-2 border-b border-[var(--border-primary)] text-xs font-semibold text-[var(--text-secondary)]">
                Detected Sources ({session.sources.length})
              </div>
              <div className="divide-y divide-slate-100">
                {session.sources.map((src) => (
                  <div key={src.sourceId} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">{src.fileName}</span>
                      {src.sheetName && <span className="ml-2 text-[var(--text-muted)]">Sheet: {src.sheetName}</span>}
                    </div>
                    <div className="flex items-center gap-3 text-[var(--text-secondary)]">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-muted)] text-[var(--text-secondary)] font-medium">{src.category}</span>
                      <span>{src.rowCount} records</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {detectedSheets.length > 1 && (
            <p className="text-[11px] text-[var(--text-muted)]">
              Detected {detectedSheets.length} worksheets in workbook. Each sheet is staged with its detected financial category.
            </p>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={!session?.sources?.length || busy}
              onClick={() => setStep(2)}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span>Continue to Map Fields</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: MAP FINANCIAL FIELDS */}
      {step === 2 && activeSource && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Map Financial Fields</h3>
              <p className="text-xs text-[var(--text-muted)]">
                Verify automatic column detections. Unmapped columns are preserved in migration metadata.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {session.sources.length > 1 && (
                <select
                  value={activeSource.sourceId}
                  onChange={(e) => setActiveSourceId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
                >
                  {session.sources.map((s) => (
                    <option key={s.sourceId} value={s.sourceId}>
                      {s.sheetName || s.fileName} ({s.category})
                    </option>
                  ))}
                </select>
              )}
              {presets.filter((p) => p.category === activeSource.category).length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const p = presets.find((x) => x._id === e.target.value);
                    if (p) {
                      setMappings((prev) => ({ ...prev, [activeSource.sourceId]: { ...p.mappings } }));
                      setNotice(`Applied saved preset "${p.name}".`);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
                >
                  <option value="" disabled>Load Saved Preset...</option>
                  {presets
                    .filter((p) => p.category === activeSource.category)
                    .map((p) => (
                      <option key={p._id} value={p._id}>{p.name}</option>
                    ))}
                </select>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-[var(--border-primary)] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Source Column</th>
                  <th className="py-2.5 px-3 font-medium">Sample Value</th>
                  <th className="py-2.5 px-3 font-medium">GymOS Destination Field</th>
                  <th className="py-2.5 px-3 font-medium">Requirement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(activeSource.headers || []).map((h) => {
                  const mappedKey = activeMap[h] || '__IGNORE__';
                  const def = activeFieldOptions.find((f) => f.key === mappedKey);
                  const sampleVal = activeSource.sampleRows?.[0]?.[h] ?? '—';
                  return (
                    <tr key={h} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{h}</td>
                      <td className="py-2 px-3 font-mono text-[var(--text-secondary)] max-w-xs truncate">{String(sampleVal)}</td>
                      <td className="py-2 px-3">
                        <select
                          value={mappedKey}
                          onChange={(e) =>
                            setMappings((prev) => ({
                              ...prev,
                              [activeSource.sourceId]: {
                                ...(prev[activeSource.sourceId] || {}),
                                [h]: e.target.value,
                              },
                            }))
                          }
                          className="w-full max-w-xs px-2.5 py-1.5 text-xs border border-[var(--border-primary)] rounded bg-[var(--bg-card)]"
                        >
                          <option value="__IGNORE__">-- Ignore / Skip --</option>
                          <option value="__STAGED_METADATA__">Preserve as Source Metadata</option>
                          {activeFieldOptions.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label} {f.required ? '*' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3">
                        {def?.required ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[11px]">
                            Required
                          </span>
                        ) : mappedKey === '__IGNORE__' ? (
                          <span className="text-slate-400">Ignored</span>
                        ) : (
                          <span className="text-[var(--text-muted)]">Optional</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-secondary)]">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Save mapping preset name..."
                className="px-2.5 py-1.5 text-xs border border-[var(--border-primary)] rounded-md"
              />
              <button
                type="button"
                disabled={!presetName.trim() || busy}
                onClick={handleSavePreset}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" /> Save Preset
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveMappingsAndRestage(3)}
                className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save &amp; Match Members</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: MATCH MEMBERS & MEMBERSHIPS */}
      {step === 3 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Member &amp; Membership Matching</h3>
              <p className="text-xs text-[var(--text-muted)]">
                Records are matched deterministically using Source ID, Biometric PIN, Phone, or Email — never by name alone.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={stagingFilter}
                onChange={(e) => { setStagingPage(1); setStagingFilter(e.target.value); }}
                className="px-2.5 py-1.5 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
              >
                <option value="ALL">All Records ({stagingTotal})</option>
                <option value="UNMATCHED_MEMBER">Unmatched Members</option>
                <option value="MANUAL_REVIEW">Ambiguous / Review</option>
                <option value="ARCHIVED_MATCH">Deleted / Archived Members</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-[var(--border-primary)] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Row</th>
                  <th className="py-2.5 px-3 font-medium">Source Member Info</th>
                  <th className="py-2.5 px-3 font-medium">Match Status &amp; Evidence</th>
                  <th className="py-2.5 px-3 font-medium">Matched GymOS Member</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">Loading records...</td></tr>
                ) : stagingRecords.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">No records found.</td></tr>
                ) : (
                  stagingRecords.map((r) => {
                    const d = r.normalizedData || {};
                    return (
                      <tr key={r._id} className="hover:bg-[var(--bg-hover)]">
                        <td className="py-2.5 px-3 font-mono text-[var(--text-muted)]">#{r.rowIndex + 1}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[var(--text-primary)]">{d.memberName || d.legacyMemberId || '—'}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            ID: {d.legacyMemberId || '—'} · PIN: {d.biometricPin || '—'} · {d.phone || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                            r.matchStatus === 'VERIFIED_MATCH'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : r.matchStatus === 'ARCHIVED_MATCH'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                          }`}>
                            {r.matchStatus}
                          </span>
                          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{(r.matchEvidence || []).join('; ')}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          {r.matchedClientProfileId ? (
                            <span className="text-emerald-700 font-medium">Linked</span>
                          ) : (
                            <span className="text-red-600">Not matched</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMatchingRecord(r);
                              handleMemberSearch(d.memberName || d.legacyMemberId || d.phone || '');
                            }}
                            className="px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer"
                          >
                            Select Member
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResolveRecord(r._id, { action: 'SKIP' })}
                            className="px-2 py-1 rounded border border-[var(--border-primary)] text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            Skip
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Continue to Financial Validation</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: VALIDATE FINANCIAL RECORDS */}
      {step === 4 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-[var(--border-secondary)]">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Source Date Format</label>
                <select
                  value={dateFormat}
                  onChange={(e) => setDateFormat(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
                >
                  {DATE_FORMATS.map((df) => (
                    <option key={df.id} value={df.id}>{df.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Default Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-[var(--border-primary)] rounded-md bg-[var(--bg-card)]"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveMappingsAndRestage(4)}
                className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                Re-Validate Records
              </button>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-emerald-700 font-medium">Valid: {stagingCounts?.byValidation?.VALID || 0}</span>
              <span className="text-amber-700 font-medium">Duplicates: {stagingCounts?.byValidation?.DUPLICATE || 0}</span>
              <span className="text-red-700 font-medium">Invalid: {stagingCounts?.byValidation?.INVALID || 0}</span>
            </div>
          </div>

          <div className="overflow-x-auto border border-[var(--border-primary)] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Row</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Reference</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount / Total</th>
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Method</th>
                  <th className="py-2.5 px-3 font-medium">Validation Issues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stagingRecords.map((r) => {
                  const d = r.normalizedData || {};
                  const amt = r.category === 'PAYMENTS' ? d.amount : r.category === 'REFUNDS' ? d.refundAmount : d.totalAmount;
                  const dt = d.paymentDate || d.invoiceDate || d.refundDate;
                  return (
                    <tr key={r._id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-2 px-3 font-mono text-[var(--text-muted)]">#{r.rowIndex + 1}</td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">{r.category}</td>
                      <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">{d.sourceInvoiceNumber || d.transactionRef || d.sourcePaymentId || d.sourceRefundRef || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono text-[var(--text-primary)]">{amt !== null && amt !== undefined ? fmtMoney(amt, d.currency) : '—'}</td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">{dt ? new Date(dt).toLocaleDateString('en-IN') : '—'}</td>
                      <td className="py-2 px-3 text-[var(--text-secondary)]">{d.paymentMethod || '—'}</td>
                      <td className="py-2 px-3">
                        {r.validationErrors?.length > 0 ? (
                          <span className="text-red-700">{r.validationErrors.join(' ')}</span>
                        ) : d.warnings?.length > 0 ? (
                          <span className="text-amber-700">{d.warnings.join(' ')}</span>
                        ) : (
                          <span className="text-emerald-700">Valid</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button type="button" onClick={() => setStep(3)} className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer">Back</button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleGeneratePreview(5)}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Review &amp; Reconcile</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: REVIEW & RECONCILE */}
      {step === 5 && (
        <div className="space-y-4">
          {previewSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Total Records</div>
                <div className="text-lg font-semibold text-[var(--text-primary)]">{previewSummary.totalRecords}</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Gross Invoice Value</div>
                <div className="text-lg font-semibold text-[var(--text-primary)]">{fmtMoney(previewSummary.grossInvoiceValue, currency)}</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Settled Payments</div>
                <div className="text-lg font-semibold text-emerald-700">{fmtMoney(previewSummary.totalSettledPayments, currency)}</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Outstanding Balance</div>
                <div className="text-lg font-semibold text-amber-700">{fmtMoney(previewSummary.totalOutstandingBalance, currency)}</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Duplicates Skipped</div>
                <div className="text-lg font-semibold text-[var(--text-secondary)]">{previewSummary.duplicateRecords}</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-3">
                <div className="text-[11px] text-[var(--text-muted)]">Needs Attention</div>
                <div className="text-lg font-semibold text-red-700">{previewSummary.recordsRequiringCorrection}</div>
              </div>
            </div>
          )}

          {previewSummary?.reconciliationTable && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 space-y-2">
              <h4 className="text-xs font-semibold text-[var(--text-primary)]">Financial Reconciliation Summary</h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div><span className="text-[var(--text-muted)] block">Source Invoices</span><strong>{fmtMoney(previewSummary.reconciliationTable.sourceInvoiceTotal, currency)}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Source Payments</span><strong>{fmtMoney(previewSummary.reconciliationTable.sourcePaymentTotal, currency)}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Skipped / Duplicate</span><strong>{fmtMoney(previewSummary.reconciliationTable.skippedOrDuplicateAmount, currency)}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Selected Invoices</span><strong className="text-emerald-700">{fmtMoney(previewSummary.reconciliationTable.selectedInvoiceTotal, currency)}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Selected Payments</span><strong className="text-emerald-700">{fmtMoney(previewSummary.reconciliationTable.selectedPaymentTotal, currency)}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Discrepancies</span><strong className="text-amber-700">{previewSummary.reconciliationTable.unresolvedDiscrepancies}</strong></div>
              </div>
            </div>
          )}

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex items-center justify-between">
            <button type="button" onClick={() => setStep(4)} className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer">Back</button>
            <button
              type="button"
              onClick={() => setStep(6)}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Proceed to Confirm &amp; Import</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 6: CONFIRM & IMPORT */}
      {step === 6 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Confirm Historical Financial Import</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Review final totals before importing. Historical records are stored with their original transaction dates and references.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 bg-[var(--bg-elevated)] rounded border border-[var(--border-primary)]">
              <div className="text-[var(--text-muted)]">Records Ready to Import</div>
              <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">{previewSummary?.selectedForImportCount || 0}</div>
            </div>
            <div className="p-3 bg-[var(--bg-elevated)] rounded border border-[var(--border-primary)]">
              <div className="text-[var(--text-muted)]">Selected Invoice Total</div>
              <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">{fmtMoney(previewSummary?.reconciliationTable?.selectedInvoiceTotal || 0, currency)}</div>
            </div>
            <div className="p-3 bg-[var(--bg-elevated)] rounded border border-[var(--border-primary)]">
              <div className="text-[var(--text-muted)]">Selected Payment Total</div>
              <div className="text-base font-semibold text-emerald-700 mt-0.5">{fmtMoney(previewSummary?.reconciliationTable?.selectedPaymentTotal || 0, currency)}</div>
            </div>
            <div className="p-3 bg-[var(--bg-elevated)] rounded border border-[var(--border-primary)]">
              <div className="text-[var(--text-muted)]">Duplicates Skipped</div>
              <div className="text-base font-semibold text-[var(--text-secondary)] mt-0.5">{previewSummary?.duplicateRecords || 0}</div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={confirmNoCharge}
              onChange={(e) => setConfirmNoCharge(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-primary)]"
            />
            <span>
              I confirm that this migration imports historical financial records only. It will not charge members, trigger payment gateways, send receipts/WhatsApp messages, or modify active memberships or biometric access permissions.
            </span>
          </label>

          <div className="flex items-center justify-between pt-2">
            <button type="button" onClick={() => setStep(5)} className="px-3.5 py-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer">Back</button>
            <button
              type="button"
              disabled={!confirmNoCharge || busy}
              onClick={handleExecuteImport}
              className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Receipt className="w-3.5 h-3.5" />}
              <span>{busy ? 'Importing Financial Records...' : 'Import Financial Records'}</span>
            </button>
          </div>
        </div>
      )}

      {/* STEP 7: MIGRATION RESULTS */}
      {step === 7 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
              <div className="text-xs text-[var(--text-muted)]">Imported Records</div>
              <div className="text-xl font-semibold text-emerald-700 mt-1">{session?.progress?.succeeded || 0}</div>
            </div>
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
              <div className="text-xs text-[var(--text-muted)]">Imported Invoice Total</div>
              <div className="text-xl font-semibold text-[var(--text-primary)] mt-1">{fmtMoney(recon.importedInvoiceTotal || 0, currency)}</div>
            </div>
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
              <div className="text-xs text-[var(--text-muted)]">Imported Payment Total</div>
              <div className="text-xl font-semibold text-emerald-700 mt-1">{fmtMoney(recon.importedPaymentTotal || 0, currency)}</div>
            </div>
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4">
              <div className="text-xs text-[var(--text-muted)]">Imported Outstanding</div>
              <div className="text-xl font-semibold text-amber-700 mt-1">{fmtMoney(recon.importedOutstandingTotal || 0, currency)}</div>
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {['SUMMARY', 'FAILED', 'RECONCILIATION'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setResultsTab(t)}
                  className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    resultsTab === t ? 'bg-slate-900 text-white' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-slate-200'
                  }`}
                >
                  {t === 'SUMMARY' ? 'Imported Records' : t === 'FAILED' ? `Failed (${session?.progress?.failed || 0})` : 'Financial Reconciliation'}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(session?.progress?.failed || 0) > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRetryFailed}
                  className="px-3 py-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry Failed Records
                </button>
              )}
              {session?.status !== 'ROLLED_BACK' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePreviewRollback}
                  className="px-3 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Safe Rollback
                </button>
              )}
              <Link
                to="/admin/finance/invoices"
                className="px-3 py-1.5 rounded bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-xs font-medium text-[var(--accent-foreground)]"
              >
                View Invoices
              </Link>
            </div>
          </div>

          {rollbackPreview && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs space-y-2">
              <div className="font-semibold text-amber-900">Rollback Safety Check</div>
              <p className="text-amber-800">
                Reversible: {rollbackPreview.reversibleInvoicesCount} invoices ({fmtMoney(rollbackPreview.reversibleInvoiceAmount, currency)}), {rollbackPreview.reversiblePaymentsCount} payments ({fmtMoney(rollbackPreview.reversiblePaymentAmount, currency)}).
              </p>
              {rollbackPreview.blockedReason && <p className="text-red-700 font-medium">{rollbackPreview.blockedReason}</p>}
              {rollbackPreview.canFullyRollback && (
                <button
                  type="button"
                  onClick={handleExecuteRollback}
                  className="px-3 py-1.5 rounded bg-red-600 text-white font-medium cursor-pointer"
                >
                  Confirm Safe Rollback
                </button>
              )}
            </div>
          )}

          {resultsTab === 'RECONCILIATION' ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-4 text-xs space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div><span className="text-[var(--text-muted)] block">Imported Invoices</span><strong>{recon.importedInvoicesCount || 0}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Imported Payments</span><strong>{recon.importedPaymentsCount || 0}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Imported Refunds</span><strong>{recon.importedRefundsCount || 0}</strong></div>
                <div><span className="text-[var(--text-muted)] block">Skipped Records</span><strong>{session?.progress?.skipped || 0}</strong></div>
              </div>
            </div>
          ) : (
            <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Row</th>
                    <th className="py-2.5 px-3 font-medium">Category</th>
                    <th className="py-2.5 px-3 font-medium">Reference</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-3 font-medium">Execution Status</th>
                    <th className="py-2.5 px-3 font-medium">Notes / Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stagingRecords
                    .filter((r) => (resultsTab === 'FAILED' ? r.executionStatus === 'FAILED' : true))
                    .map((r) => {
                      const d = r.normalizedData || {};
                      const amt = r.category === 'PAYMENTS' ? d.amount : r.category === 'REFUNDS' ? d.refundAmount : d.totalAmount;
                      return (
                        <tr key={r._id} className="hover:bg-[var(--bg-hover)]">
                          <td className="py-2 px-3 font-mono text-[var(--text-muted)]">#{r.rowIndex + 1}</td>
                          <td className="py-2 px-3 text-[var(--text-secondary)]">{r.category}</td>
                          <td className="py-2 px-3 font-mono text-[var(--text-secondary)]">{d.sourceInvoiceNumber || d.transactionRef || d.sourcePaymentId || '—'}</td>
                          <td className="py-2 px-3 text-right font-mono text-[var(--text-primary)]">{fmtMoney(amt || 0, d.currency)}</td>
                          <td className="py-2 px-3 font-medium">{r.executionStatus}</td>
                          <td className="py-2 px-3 text-red-700">{r.executionError || '—'}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Manual Member Selection Modal */}
      {matchingRecord && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-card)] rounded-lg border border-[var(--border-primary)] max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Users className="w-4 h-4" /> Match Member for Row #{matchingRecord.rowIndex + 1}
              </h4>
              <button type="button" onClick={() => setMatchingRecord(null)} className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">Close</button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={memberQuery}
                onChange={(e) => handleMemberSearch(e.target.value)}
                placeholder="Search by name, phone, member ID, or PIN..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-[var(--border-primary)] rounded-md"
              />
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-[var(--border-primary)] rounded-md">
              {memberSearchBusy ? (
                <div className="p-4 text-center text-xs text-[var(--text-muted)]">Searching...</div>
              ) : memberResults.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--text-muted)]">No matching members found.</div>
              ) : (
                memberResults.map((m) => (
                  <div key={m._id} className="p-2.5 flex items-center justify-between text-xs hover:bg-[var(--bg-hover)]">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {m.fullName} {m.isDeleted && <span className="text-amber-700">(Archived)</span>}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        ID: {m.clientId || m.legacyMemberId || '—'} · PIN: {m.biometricUserId || '—'} · {m.phone || '—'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResolveRecord(matchingRecord._id, { targetClientProfileId: m._id, action: 'CREATE_NEW' })}
                      className="px-2.5 py-1 rounded bg-[var(--accent-solid)] text-white text-[11px] font-medium cursor-pointer"
                    >
                      Select
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
