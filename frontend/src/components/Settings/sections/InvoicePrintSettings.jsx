import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  Download,
  Save,
  Copy,
  Star,
  Trash2,
  Plus,
  RotateCcw,
  Undo2,
  Redo2,
  GripVertical,
  Eye,
  EyeOff,
  ZoomIn,
  ZoomOut,
  Lock,
  Unlock,
  Check,
  AlertTriangle,
  Loader2,
  Upload,
} from 'lucide-react';
import invoicePrintService, { saveEffectivePrintConfigCache } from '../../../services/invoicePrintService.js';
import { printDocumentHtml } from '../../../services/printService.js';
import {
  FONT_OPTIONS,
  PAPER_FORMAT_PRESETS,
  SAMPLE_INVOICE_DATA,
  buildCustomInvoiceHtml,
  computePrintableArea,
  convertMmToUnit,
  convertUnitToMm,
  downloadCustomInvoicePdf,
} from '../../../services/invoiceRenderer.js';

const TABS = [
  { id: 'paper', label: 'Paper' },
  { id: 'typography', label: 'Typography' },
  { id: 'layout', label: 'Layout' },
  { id: 'content', label: 'Content' },
  { id: 'profiles', label: 'Profiles' },
];

const FALLBACK_SECTIONS = [
  { id: 'sec-header', type: 'GYM_HEADER', label: 'Gym Header', visible: true, align: 'center', spacingTopMm: 0, spacingBottomMm: 3 },
  { id: 'sec-div-1', type: 'DIVIDER', label: 'Divider', visible: true, align: 'center', spacingTopMm: 1, spacingBottomMm: 1 },
  { id: 'sec-meta', type: 'INVOICE_META', label: 'Invoice Details', visible: true, align: 'left', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-member', type: 'MEMBER_INFO', label: 'Member Details', visible: true, align: 'left', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-membership', type: 'MEMBERSHIP_INFO', label: 'Membership Info', visible: true, align: 'left', spacingTopMm: 1, spacingBottomMm: 2 },
  { id: 'sec-items', type: 'LINE_ITEMS', label: 'Line Items Table', visible: true, align: 'left', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-totals', type: 'TOTALS', label: 'Totals & Balance', visible: true, align: 'right', spacingTopMm: 2, spacingBottomMm: 2 },
  { id: 'sec-payment', type: 'PAYMENT_INFO', label: 'Payment Info', visible: true, align: 'left', spacingTopMm: 1, spacingBottomMm: 2 },
  { id: 'sec-footer', type: 'FOOTER', label: 'Footer', visible: true, align: 'center', spacingTopMm: 3, spacingBottomMm: 0 },
];

const FALLBACK_PROFILE = {
  _id: 'local-default',
  name: 'Custom Membership Invoice',
  printerType: 'STANDARD',
  paper: { format: 'CUSTOM', widthMm: 150, heightMm: 180, heightMode: 'FIXED', orientation: 'PORTRAIT' },
  margins: { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8, locked: true },
  offsets: { horizontalMm: 0, verticalMm: 0 },
  typography: {
    fontFamily: 'Arial',
    baseFontSizePt: 12,
    lineHeight: 1.38,
    textColor: '#000000',
    gymNamePt: 20,
    invoiceTitlePt: 18,
    memberNamePt: 13,
    infoPt: 12,
    tableHeaderPt: 11,
    tableBodyPt: 12,
    totalPt: 20,
    statusPt: 12,
    footerPt: 10,
  },
  printScale: 100,
  copies: 1,
  isDefault: true,
};

const FALLBACK_TEMPLATE = {
  _id: 'local-classic',
  name: 'Classic Invoice',
  isBuiltIn: true,
  isDefault: true,
  sections: FALLBACK_SECTIONS,
  tableColumns: { description: true, quantity: true, unitPrice: false, amount: true },
  style: { logoWidthMm: 32, borderThicknessPx: 1, cellPaddingMm: 2, sectionGapMm: 3, dividerStyle: 'solid' },
  content: {
    showLogo: true, showGymName: true, showBranchName: true, showAddress: true, showPhone: true,
    showEmail: true, showGstin: true, showInvoiceNumber: true, showInvoiceDate: true,
    showInvoiceStatus: true, showMemberId: true, showMemberPhone: true, showMembershipDates: true,
    showPaymentMethod: true, showReferenceNumber: true, showOutstandingBalance: true,
    showTaxBreakdown: true, showReceivedBy: true, showSignature: false, showPoweredBy: true,
    thankYouMessage: 'Thank you for training with us!', termsAndConditions: '', notes: '',
  },
  preprinted: { enabled: false, guideImageDataUrl: '', hideHeaderText: false },
};

const inputCls =
  'w-full px-2.5 py-1.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]';
const labelCls = 'block text-[10px] font-mono uppercase tracking-wide text-[var(--text-muted)] mb-1';
const btnSecondaryCls =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium cursor-pointer transition-colors';

export default function InvoicePrintSettings({ onDirtyChange }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('paper');
  const [unit, setUnit] = useState('mm');

  const [profiles, setProfiles] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [profile, setProfile] = useState(FALLBACK_PROFILE);
  const [template, setTemplate] = useState(FALLBACK_TEMPLATE);
  const [dirty, setDirty] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);

  const [pastTemplates, setPastTemplates] = useState([]);
  const [futureTemplates, setFutureTemplates] = useState([]);
  const dragIdxRef = useRef(null);

  const [previewZoom, setPreviewZoom] = useState(0.75);
  const [showGuides, setShowGuides] = useState(true);
  const [testPrintMode, setTestPrintMode] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await invoicePrintService.getBootstrap();
      const loadedProfiles = res.profiles || [];
      const loadedTemplates = res.templates || [];
      setProfiles(loadedProfiles);
      setTemplates(loadedTemplates);
      const eff = res.effectiveProfile || loadedProfiles[0] || FALLBACK_PROFILE;
      setProfile(eff);
      const effTpl =
        loadedTemplates.find((t) => eff?.templateId && String(t._id) === String(eff.templateId)) ||
        loadedTemplates.find((t) => t.isDefault) ||
        loadedTemplates[0] ||
        FALLBACK_TEMPLATE;
      setTemplate(effTpl);
      setUsingFallback(false);
      saveEffectivePrintConfigCache({ profile: eff, template: effTpl });
      setDirty(false);
      onDirtyChange?.(false);
    } catch (err) {
      setUsingFallback(true);
      setProfiles([FALLBACK_PROFILE]);
      setTemplates([FALLBACK_TEMPLATE]);
      setProfile(FALLBACK_PROFILE);
      setTemplate(FALLBACK_TEMPLATE);
      setError(`${err.message || 'Backend print settings endpoint unavailable.'} Showing local preview — restart/deploy the backend to save changes.`);
    } finally {
      setLoading(false);
    }
  }, [onDirtyChange]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const markDirty = () => {
    if (!dirty) {
      setDirty(true);
      onDirtyChange?.(true);
    }
  };

  const updateProfile = (patch) => {
    setProfile((prev) => ({ ...prev, ...patch }));
    markDirty();
  };

  const updatePaper = (patch) => {
    setProfile((prev) => ({ ...prev, paper: { ...(prev?.paper || {}), ...patch } }));
    markDirty();
  };

  const updateMargin = (key, valMm) => {
    const num = Math.max(0, Math.min(60, Number(valMm) || 0));
    setProfile((prev) => {
      const cur = prev?.margins || {};
      const next = cur.locked
        ? { ...cur, topMm: num, bottomMm: num, leftMm: num, rightMm: num }
        : { ...cur, [key]: num };
      return { ...prev, margins: next };
    });
    markDirty();
  };

  const updateTypography = (patch) => {
    setProfile((prev) => ({ ...prev, typography: { ...(prev?.typography || {}), ...patch } }));
    markDirty();
  };

  const mutateTemplate = (updater) => {
    setTemplate((prev) => {
      if (!prev) return prev;
      setPastTemplates((p) => [...p.slice(-19), prev]);
      setFutureTemplates([]);
      return typeof updater === 'function' ? updater(prev) : updater;
    });
    markDirty();
  };

  const handleUndo = () => {
    if (pastTemplates.length === 0) return;
    const prev = pastTemplates[pastTemplates.length - 1];
    setPastTemplates((p) => p.slice(0, -1));
    setFutureTemplates((f) => [template, ...f]);
    setTemplate(prev);
    markDirty();
  };

  const handleRedo = () => {
    if (futureTemplates.length === 0) return;
    const next = futureTemplates[0];
    setFutureTemplates((f) => f.slice(1));
    setPastTemplates((p) => [...p, template]);
    setTemplate(next);
    markDirty();
  };

  const handleSaveAll = async () => {
    if (!profile) return;
    if (usingFallback) {
      saveEffectivePrintConfigCache({ profile, template });
      setDirty(false);
      onDirtyChange?.(false);
      setNotice('Saved locally for this browser. Restart backend to sync to database.');
      setTimeout(() => setNotice(''), 3500);
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      let savedTpl = template;
      if (template) {
        const tRes = await invoicePrintService.saveTemplate(template);
        savedTpl = tRes.template;
        setTemplate(savedTpl);
        setTemplates((list) => list.map((x) => (x._id === savedTpl._id ? savedTpl : x)));
      }
      const pRes = await invoicePrintService.updateProfile(profile._id, {
        ...profile,
        templateId: savedTpl?._id || profile.templateId,
      });
      setProfile(pRes.profile);
      setProfiles((list) => list.map((x) => (x._id === pRes.profile._id ? pRes.profile : x)));
      if (pRes.profile?.isDefault) {
        saveEffectivePrintConfigCache({ profile: pRes.profile, template: savedTpl });
      }
      setDirty(false);
      onDirtyChange?.(false);
      setNotice('Invoice & print settings saved.');
      setTimeout(() => setNotice(''), 3000);
    } catch (err) {
      setError(err.message || 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const area = useMemo(() => computePrintableArea(profile || FALLBACK_PROFILE), [profile]);
  const overflowWarning =
    area.printableWidthMm < 35
      ? 'Printable width is very narrow (< 35 mm). Reduce left/right margins or widen paper.'
      : area.heightMode === 'FIXED' && area.printableHeightMm !== null && area.printableHeightMm < 40
        ? 'Printable height is very short (< 40 mm). Content may overflow.'
        : '';

  const previewHtml = useMemo(
    () =>
      buildCustomInvoiceHtml({
        invoice: SAMPLE_INVOICE_DATA,
        profile: profile || FALLBACK_PROFILE,
        template: template || FALLBACK_TEMPLATE,
        showGuides,
        isTestPrint: testPrintMode,
      }),
    [profile, template, showGuides, testPrintMode]
  );

  const handlePrint = (isTest = false) => {
    const html = buildCustomInvoiceHtml({
      invoice: SAMPLE_INVOICE_DATA,
      profile: profile || FALLBACK_PROFILE,
      template: template || FALLBACK_TEMPLATE,
      showGuides: false,
      isTestPrint: isTest,
    });
    printDocumentHtml(html);
  };

  const handleDownloadPdf = () => {
    downloadCustomInvoicePdf({
      invoice: SAMPLE_INVOICE_DATA,
      profile: profile || FALLBACK_PROFILE,
      template: template || FALLBACK_TEMPLATE,
    });
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading invoice &amp; print settings…
      </div>
    );
  }

  const p = profile || FALLBACK_PROFILE;
  const paper = p.paper || FALLBACK_PROFILE.paper;
  const margins = p.margins || FALLBACK_PROFILE.margins;
  const offsets = p.offsets || FALLBACK_PROFILE.offsets;
  const ty = p.typography || FALLBACK_PROFILE.typography;
  const t = template || FALLBACK_TEMPLATE;
  const c = t.content || FALLBACK_TEMPLATE.content;
  const st = t.style || FALLBACK_TEMPLATE.style;
  const sections = t.sections || FALLBACK_SECTIONS;

  const pxWidth = Math.round(area.widthMm * 3.78);
  const pxHeight = area.heightMode === 'AUTO' ? 560 : Math.round(area.heightMm * 3.78);

  return (
    <div className="space-y-4 text-xs">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-primary)]">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">Invoice &amp; Print Settings</h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            Configure custom paper sizes, typography, layout templates, and printer profiles.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => handlePrint(true)} className={btnSecondaryCls}>
            <Printer className="w-3.5 h-3.5" /> Test Print
          </button>
          <button type="button" onClick={handleDownloadPdf} className={btnSecondaryCls}>
            <Download className="w-3.5 h-3.5" /> Download PDF
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent-solid)] hover:opacity-90 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? 'Saving…' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" /> {notice}
        </div>
      )}
      {error && (
        <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> <span>{error}</span>
        </div>
      )}

      {/* Two-column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Controls */}
        <div className="xl:col-span-5 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="flex flex-wrap border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2.5 text-[11px] font-semibold cursor-pointer border-b-2 transition-colors ${
                  activeTab === tab.id
                    ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--bg-card)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-4 space-y-4">
            {/* PAPER & DIMENSIONS */}
            {activeTab === 'paper' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2">
                    <label className={labelCls}>Paper Format</label>
                    <select
                      value={paper.format || 'CUSTOM'}
                      onChange={(e) => {
                        const preset = PAPER_FORMAT_PRESETS[e.target.value];
                        if (preset) updatePaper({ ...preset });
                      }}
                      className={inputCls}
                    >
                      {Object.values(PAPER_FORMAT_PRESETS).map((f) => (
                        <option key={f.format} value={f.format}>{f.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Units</label>
                    <select value={unit} onChange={(e) => setUnit(e.target.value)} className={inputCls}>
                      <option value="mm">Millimetres (mm)</option>
                      <option value="cm">Centimetres (cm)</option>
                      <option value="in">Inches (in)</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Orientation</label>
                    <select value={paper.orientation || 'PORTRAIT'} onChange={(e) => updatePaper({ orientation: e.target.value })} className={inputCls}>
                      <option value="PORTRAIT">Portrait</option>
                      <option value="LANDSCAPE">Landscape</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Width ({unit})</label>
                    <input type="number" step={unit === 'in' ? '0.1' : '1'} value={convertMmToUnit(paper.widthMm, unit)} onChange={(e) => updatePaper({ format: 'CUSTOM', widthMm: convertUnitToMm(e.target.value, unit) })} className={`${inputCls} font-mono`} />
                  </div>
                  <div>
                    <label className={labelCls}>Height Mode</label>
                    <select value={paper.heightMode || 'FIXED'} onChange={(e) => updatePaper({ heightMode: e.target.value })} className={inputCls}>
                      <option value="FIXED">Fixed Height</option>
                      <option value="AUTO">Automatic (Dynamic)</option>
                    </select>
                  </div>
                  {paper.heightMode !== 'AUTO' && (
                    <div>
                      <label className={labelCls}>Height ({unit})</label>
                      <input type="number" step={unit === 'in' ? '0.1' : '1'} value={convertMmToUnit(paper.heightMm, unit)} onChange={(e) => updatePaper({ format: 'CUSTOM', heightMm: convertUnitToMm(e.target.value, unit) })} className={`${inputCls} font-mono`} />
                    </div>
                  )}
                  <div>
                    <label className={labelCls}>Print Scale (%)</label>
                    <input type="number" min={50} max={150} value={p.printScale || 100} onChange={(e) => updateProfile({ printScale: Number(e.target.value) || 100 })} className={`${inputCls} font-mono`} />
                  </div>
                </div>

                {/* Margins */}
                <div className="pt-3 border-t border-[var(--border-secondary)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={labelCls}>Margins ({unit})</span>
                    <button
                      type="button"
                      onClick={() => updateProfile({ margins: { ...margins, locked: !margins.locked } })}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {margins.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {margins.locked ? 'Locked' : 'Independent'}
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { k: 'topMm', label: 'Top' },
                      { k: 'rightMm', label: 'Right' },
                      { k: 'bottomMm', label: 'Bottom' },
                      { k: 'leftMm', label: 'Left' },
                    ].map((m) => (
                      <div key={m.k}>
                        <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">{m.label}</label>
                        <input type="number" step="0.5" min={0} value={convertMmToUnit(margins[m.k], unit)} onChange={(e) => updateMargin(m.k, convertUnitToMm(e.target.value, unit))} className={`${inputCls} px-2 py-1 font-mono`} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Offsets */}
                <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[var(--border-secondary)]">
                  <div>
                    <label className={labelCls}>Horizontal Offset (mm)</label>
                    <input type="number" step="0.5" value={offsets.horizontalMm || 0} onChange={(e) => updateProfile({ offsets: { ...offsets, horizontalMm: Number(e.target.value) || 0 } })} className={`${inputCls} font-mono`} />
                  </div>
                  <div>
                    <label className={labelCls}>Vertical Offset (mm)</label>
                    <input type="number" step="0.5" value={offsets.verticalMm || 0} onChange={(e) => updateProfile({ offsets: { ...offsets, verticalMm: Number(e.target.value) || 0 } })} className={`${inputCls} font-mono`} />
                  </div>
                </div>

                <div className="p-2.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-primary)] font-mono text-[11px] text-[var(--text-secondary)]">
                  Printable Area: <strong className="text-[var(--text-primary)]">{area.printableWidthMm} × {area.printableHeightMm ?? 'AUTO'} mm</strong>
                </div>
              </div>
            )}

            {/* TYPOGRAPHY */}
            {activeTab === 'typography' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Font Family</label>
                    <select value={ty.fontFamily || 'Arial'} onChange={(e) => updateTypography({ fontFamily: e.target.value })} className={inputCls}>
                      {FONT_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Text Color</label>
                    <input type="color" value={ty.textColor || '#000000'} onChange={(e) => updateTypography({ textColor: e.target.value })} className="w-full h-8 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] cursor-pointer" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { k: 'baseFontSizePt', label: 'Base Size (pt)' },
                    { k: 'gymNamePt', label: 'Gym Name (pt)' },
                    { k: 'invoiceTitlePt', label: 'Invoice Title (pt)' },
                    { k: 'memberNamePt', label: 'Member Name (pt)' },
                    { k: 'infoPt', label: 'General Info (pt)' },
                    { k: 'tableHeaderPt', label: 'Table Headings (pt)' },
                    { k: 'tableBodyPt', label: 'Table Content (pt)' },
                    { k: 'totalPt', label: 'Total Amount (pt)' },
                    { k: 'statusPt', label: 'Payment Status (pt)' },
                    { k: 'footerPt', label: 'Footer (pt)' },
                  ].map((f) => (
                    <div key={f.k}>
                      <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">{f.label}</label>
                      <input type="number" step="0.5" min={6} max={32} value={ty[f.k] ?? 12} onChange={(e) => updateTypography({ [f.k]: Number(e.target.value) || 10 })} className={`${inputCls} px-2 py-1 font-mono`} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* LAYOUT DESIGNER */}
            {activeTab === 'layout' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={template?._id || ''}
                    onChange={(e) => {
                      const next = templates.find((x) => x._id === e.target.value);
                      if (next) {
                        setTemplate(next);
                        updateProfile({ templateId: next._id });
                      }
                    }}
                    className={`${inputCls} flex-1`}
                  >
                    {templates.map((tpl) => (
                      <option key={tpl._id} value={tpl._id}>{tpl.name}{tpl.isBuiltIn ? ' (Built-in)' : ''}</option>
                    ))}
                  </select>
                  <button type="button" onClick={handleUndo} disabled={pastTemplates.length === 0} title="Undo" className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"><Undo2 className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={handleRedo} disabled={futureTemplates.length === 0} title="Redo" className="p-1.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"><Redo2 className="w-3.5 h-3.5" /></button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">Logo (mm)</label>
                    <input type="number" min={10} max={120} value={st.logoWidthMm || 32} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, style: { ...tpl.style, logoWidthMm: Number(e.target.value) || 32 } }))} className={`${inputCls} px-2 py-1 font-mono`} />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">Divider</label>
                    <select value={st.dividerStyle || 'solid'} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, style: { ...tpl.style, dividerStyle: e.target.value } }))} className={`${inputCls} px-2 py-1`}>
                      <option value="solid">Solid</option>
                      <option value="dashed">Dashed</option>
                      <option value="none">None</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">Cell Pad</label>
                    <input type="number" step="0.5" min={0.5} max={6} value={st.cellPaddingMm || 2} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, style: { ...tpl.style, cellPaddingMm: Number(e.target.value) || 2 } }))} className={`${inputCls} px-2 py-1 font-mono`} />
                  </div>
                </div>

                <div className={labelCls}>Drag sections to reorder</div>
                <div className="space-y-1 max-h-[260px] overflow-y-auto">
                  {sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => { dragIdxRef.current = idx; }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        const from = dragIdxRef.current;
                        if (from === null || from === idx) return;
                        mutateTemplate((tpl) => {
                          const arr = [...tpl.sections];
                          const [moved] = arr.splice(from, 1);
                          arr.splice(idx, 0, moved);
                          return { ...tpl, sections: arr };
                        });
                        dragIdxRef.current = null;
                      }}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] cursor-grab text-[var(--text-primary)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        <span className="truncate font-medium">{sec.label || sec.type}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={sec.align || 'left'}
                          onChange={(e) => mutateTemplate((tpl) => ({
                            ...tpl,
                            sections: tpl.sections.map((s, i) => (i === idx ? { ...s, align: e.target.value } : s)),
                          }))}
                          className="text-[10px] px-1 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-primary)] text-[var(--text-primary)]"
                        >
                          <option value="left">L</option>
                          <option value="center">C</option>
                          <option value="right">R</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => mutateTemplate((tpl) => ({
                            ...tpl,
                            sections: tpl.sections.map((s, i) => (i === idx ? { ...s, visible: s.visible === false } : s)),
                          }))}
                          className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          {sec.visible === false ? <EyeOff className="w-3.5 h-3.5 text-[var(--text-muted)]" /> : <Eye className="w-3.5 h-3.5 text-emerald-500" />}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Preprinted Stationery Mode */}
                <div className="pt-2 border-t border-[var(--border-secondary)] space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={Boolean(t.preprinted?.enabled)}
                      onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, preprinted: { ...(tpl.preprinted || {}), enabled: e.target.checked } }))}
                    />
                    <span className="font-semibold">Preprinted Stationery Mode</span>
                  </label>
                  {t.preprinted?.enabled && (
                    <div className="space-y-2 pl-4">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[var(--text-primary)] cursor-pointer text-[11px]">
                        <Upload className="w-3 h-3" /> Upload Guide Image (non-printing)
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file || file.size > 2 * 1024 * 1024) return;
                            const reader = new FileReader();
                            reader.onload = () => mutateTemplate((tpl) => ({
                              ...tpl,
                              preprinted: { ...(tpl.preprinted || {}), guideImageDataUrl: String(reader.result || '') },
                            }));
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-[11px] text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={Boolean(t.preprinted?.hideHeaderText)}
                          onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, preprinted: { ...(tpl.preprinted || {}), hideHeaderText: e.target.checked } }))}
                        />
                        Hide preprinted header text
                      </label>
                    </div>
                  )}
                </div>

                {!usingFallback && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await invoicePrintService.duplicateTemplate(template._id);
                        setTemplates((l) => [...l, res.template]);
                        setTemplate(res.template);
                      }}
                      className={btnSecondaryCls}
                    >
                      <Copy className="w-3 h-3" /> Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await invoicePrintService.restoreBuiltInTemplates();
                        setTemplates(res.templates || []);
                        setNotice('Built-in templates restored.');
                      }}
                      className={btnSecondaryCls}
                    >
                      <RotateCcw className="w-3 h-3" /> Restore Built-ins
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* INVOICE CONTENT */}
            {activeTab === 'content' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    ['showLogo', 'Gym Logo'],
                    ['showGymName', 'Gym Name'],
                    ['showBranchName', 'Branch Name'],
                    ['showAddress', 'Address'],
                    ['showPhone', 'Phone'],
                    ['showGstin', 'GSTIN'],
                    ['showMemberId', 'Member ID'],
                    ['showMemberPhone', 'Member Phone'],
                    ['showMembershipDates', 'Validity Dates'],
                    ['showPaymentMethod', 'Payment Method'],
                    ['showTaxBreakdown', 'Tax Breakdown'],
                    ['showOutstandingBalance', 'Balance Due'],
                    ['showReceivedBy', 'Received By'],
                    ['showSignature', 'Signature Line'],
                    ['showPoweredBy', 'Powered by GymOS'],
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 p-1.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={key === 'showSignature' ? Boolean(c[key]) : c[key] !== false}
                        onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, content: { ...(tpl.content || {}), [key]: e.target.checked } }))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <label className={labelCls}>Thank-You Message</label>
                  <input type="text" value={c.thankYouMessage || ''} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, content: { ...(tpl.content || {}), thankYouMessage: e.target.value } }))} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Terms &amp; Conditions</label>
                  <textarea rows={2} value={c.termsAndConditions || ''} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, content: { ...(tpl.content || {}), termsAndConditions: e.target.value } }))} className={inputCls} />
                </div>
              </div>
            )}

            {/* PRINTER PROFILES */}
            {activeTab === 'profiles' && (
              <div className="space-y-2.5">
                {!usingFallback && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await invoicePrintService.createProfile({
                        name: 'New Custom Profile',
                        paper: { format: 'CUSTOM', widthMm: 150, heightMm: 180, heightMode: 'FIXED', orientation: 'PORTRAIT' },
                        margins: { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8, locked: true },
                        templateId: template?._id || null,
                      });
                      setProfiles((l) => [...l, res.profile]);
                      setProfile(res.profile);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-solid)] text-white font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Printer Profile
                  </button>
                )}
                <div className="space-y-1.5">
                  {profiles.map((pr) => (
                    <div
                      key={pr._id}
                      onClick={() => setProfile(pr)}
                      className={`p-2.5 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                        profile?._id === pr._id
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-primary)] bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5 truncate">
                          {pr.name}
                          {pr.isDefault && <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[9px]">DEFAULT</span>}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]">
                          {pr.paper?.widthMm} × {pr.paper?.heightMode === 'AUTO' ? 'AUTO' : pr.paper?.heightMm} mm · {pr.paper?.format}
                        </div>
                      </div>
                      {!usingFallback && (
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {!pr.isDefault && (
                            <button type="button" title="Set as default" onClick={async () => {
                              await invoicePrintService.setDefaultProfile(pr._id);
                              await loadData();
                            }} className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"><Star className="w-3.5 h-3.5 text-amber-500" /></button>
                          )}
                          <button type="button" title="Duplicate" onClick={async () => {
                            const res = await invoicePrintService.duplicateProfile(pr._id);
                            setProfiles((l) => [...l, res.profile]);
                          }} className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"><Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" /></button>
                          {!pr.isDefault && (
                            <button type="button" title="Archive" onClick={async () => {
                              await invoicePrintService.archiveProfile(pr._id);
                              await loadData();
                            }} className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"><Trash2 className="w-3.5 h-3.5 text-rose-500" /></button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Print Preview */}
        <div className="xl:col-span-7 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg overflow-hidden">
          <div className="px-3 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[11px] text-[var(--text-secondary)]">
              {area.widthMm} × {area.heightMode === 'AUTO' ? 'AUTO' : area.heightMm} mm · Scale {p.printScale || 100}%
            </div>
            <div className="flex items-center gap-1.5 text-[var(--text-primary)]">
              <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer mr-1">
                <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} /> Guides
              </label>
              <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer mr-1">
                <input type="checkbox" checked={testPrintMode} onChange={(e) => setTestPrintMode(e.target.checked)} /> Calibration
              </label>
              <button type="button" onClick={() => setPreviewZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))} className="p-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] cursor-pointer"><ZoomOut className="w-3.5 h-3.5" /></button>
              <span className="font-mono text-[11px] w-10 text-center">{Math.round(previewZoom * 100)}%</span>
              <button type="button" onClick={() => setPreviewZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))} className="p-1 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] cursor-pointer"><ZoomIn className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => setPreviewZoom(1)} className="px-2 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-card)] text-[10px] cursor-pointer">100%</button>
            </div>
          </div>

          {overflowWarning && (
            <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> {overflowWarning}
            </div>
          )}

          <div className="p-5 bg-[var(--bg-elevated)] overflow-auto max-h-[680px] flex justify-center">
            <div
              style={{
                width: `${pxWidth}px`,
                height: `${pxHeight}px`,
                transform: `scale(${previewZoom})`,
                transformOrigin: 'top center',
              }}
              className="bg-white shadow-xl border border-neutral-300 shrink-0"
            >
              <iframe
                title="Live Invoice Preview"
                srcDoc={previewHtml}
                style={{ width: '100%', height: '100%', border: '0', display: 'block', background: '#ffffff' }}
                sandbox="allow-same-origin"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
