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
  { id: 'layout', label: 'Layout Designer' },
  { id: 'content', label: 'Content' },
  { id: 'profiles', label: 'Profiles' },
];

export default function InvoicePrintSettings({ onDirtyChange }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('paper');
  const [unit, setUnit] = useState('mm');

  const [profiles, setProfiles] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [profile, setProfile] = useState(null);
  const [template, setTemplate] = useState(null);
  const [dirty, setDirty] = useState(false);

  // Undo/redo stack for Layout Designer
  const [pastTemplates, setPastTemplates] = useState([]);
  const [futureTemplates, setFutureTemplates] = useState([]);
  const dragIdxRef = useRef(null);

  // Preview controls
  const [previewZoom, setPreviewZoom] = useState(0.85);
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
      const eff = res.effectiveProfile || loadedProfiles[0] || null;
      setProfile(eff);
      const effTpl =
        loadedTemplates.find((t) => eff?.templateId && String(t._id) === String(eff.templateId)) ||
        loadedTemplates.find((t) => t.isDefault) ||
        loadedTemplates[0] ||
        null;
      setTemplate(effTpl);
      if (eff) saveEffectivePrintConfigCache({ profile: eff, template: effTpl });
      setDirty(false);
      onDirtyChange?.(false);
    } catch (err) {
      setError(err.message || 'Failed to load invoice print settings.');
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

  const area = useMemo(() => computePrintableArea(profile || {}), [profile]);
  const overflowWarning =
    area.printableWidthMm < 35
      ? 'Printable width is very narrow (< 35 mm). Reduce left/right margins or widen paper.'
      : area.heightMode === 'FIXED' && area.printableHeightMm !== null && area.printableHeightMm < 40
        ? 'Printable height is very short (< 40 mm). Content may overflow.'
        : '';

  const previewHtml = useMemo(() => {
    if (!profile || !template) return '';
    return buildCustomInvoiceHtml({
      invoice: SAMPLE_INVOICE_DATA,
      profile,
      template,
      showGuides,
      isTestPrint: testPrintMode,
    });
  }, [profile, template, showGuides, testPrintMode]);

  const handlePrint = (isTest = false) => {
    const html = buildCustomInvoiceHtml({
      invoice: SAMPLE_INVOICE_DATA,
      profile,
      template,
      showGuides: false,
      isTestPrint: isTest,
    });
    printDocumentHtml(html);
  };

  const handleDownloadPdf = () => {
    downloadCustomInvoicePdf({ invoice: SAMPLE_INVOICE_DATA, profile, template });
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#9CA0A8]">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading invoice &amp; print settings…
      </div>
    );
  }

  const p = profile || {};
  const paper = p.paper || { format: 'CUSTOM', widthMm: 150, heightMm: 180, heightMode: 'FIXED', orientation: 'PORTRAIT' };
  const margins = p.margins || { topMm: 8, bottomMm: 8, leftMm: 8, rightMm: 8, locked: true };
  const offsets = p.offsets || { horizontalMm: 0, verticalMm: 0 };
  const ty = p.typography || {};
  const t = template || {};
  const c = t.content || {};
  const st = t.style || {};
  const sections = t.sections || [];

  const pxWidth = Math.round(area.widthMm * 3.78);
  const pxHeight = area.heightMode === 'AUTO' ? 560 : Math.round(area.heightMm * 3.78);

  return (
    <div className="space-y-4 text-xs">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle,#2A2A32)]">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary,#F5F5F7)]">Invoice &amp; Print Settings</h2>
          <p className="text-[11px] text-[var(--text-muted,#9CA0A8)]">
            Configure custom paper sizes, typography, layout templates, and printer profiles.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePrint(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle,#2A2A32)] bg-[var(--surface-card,#16161A)] text-[var(--text-primary,#F5F5F7)] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Test Print
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle,#2A2A32)] bg-[var(--surface-card,#16161A)] text-[var(--text-primary,#F5F5F7)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download PDF
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D62E1F] hover:bg-[#E03929] text-white font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? 'Saving…' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" /> {notice}
        </div>
      )}
      {error && (
        <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5" /> {error}
        </div>
      )}

      {/* Two-column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Controls */}
        <div className="xl:col-span-5 bg-[var(--surface-card,#16161A)] border border-[var(--border-subtle,#2A2A32)] rounded-lg overflow-hidden">
          <div className="flex flex-wrap border-b border-[var(--border-subtle,#2A2A32)] bg-[var(--surface-base,#111114)]">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 text-[11px] font-semibold cursor-pointer border-b-2 transition-colors ${
                  activeTab === tab.id
                    ? 'border-[#D62E1F] text-[var(--text-primary,#F5F5F7)]'
                    : 'border-transparent text-[var(--text-muted,#9CA0A8)] hover:text-[var(--text-primary,#F5F5F7)]'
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
                    <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Paper Format</label>
                    <select
                      value={paper.format || 'CUSTOM'}
                      onChange={(e) => {
                        const preset = PAPER_FORMAT_PRESETS[e.target.value];
                        if (preset) updatePaper({ ...preset });
                      }}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] text-[var(--text-primary,#F5F5F7)]"
                    >
                      {Object.values(PAPER_FORMAT_PRESETS).map((f) => (
                        <option key={f.format} value={f.format}>{f.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Units</label>
                    <select
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] text-[var(--text-primary,#F5F5F7)]"
                    >
                      <option value="mm">Millimetres (mm)</option>
                      <option value="cm">Centimetres (cm)</option>
                      <option value="in">Inches (in)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Orientation</label>
                    <select
                      value={paper.orientation || 'PORTRAIT'}
                      onChange={(e) => updatePaper({ orientation: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] text-[var(--text-primary,#F5F5F7)]"
                    >
                      <option value="PORTRAIT">Portrait</option>
                      <option value="LANDSCAPE">Landscape</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Width ({unit})</label>
                    <input
                      type="number"
                      step={unit === 'in' ? '0.1' : '1'}
                      value={convertMmToUnit(paper.widthMm, unit)}
                      onChange={(e) => updatePaper({ format: 'CUSTOM', widthMm: convertUnitToMm(e.target.value, unit) })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Height Mode</label>
                    <select
                      value={paper.heightMode || 'FIXED'}
                      onChange={(e) => updatePaper({ heightMode: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)]"
                    >
                      <option value="FIXED">Fixed Height</option>
                      <option value="AUTO">Automatic (Dynamic)</option>
                    </select>
                  </div>
                  {paper.heightMode !== 'AUTO' && (
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Height ({unit})</label>
                      <input
                        type="number"
                        step={unit === 'in' ? '0.1' : '1'}
                        value={convertMmToUnit(paper.heightMm, unit)}
                        onChange={(e) => updatePaper({ format: 'CUSTOM', heightMm: convertUnitToMm(e.target.value, unit) })}
                        className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)] mb-1">Print Scale (%)</label>
                    <input
                      type="number"
                      min={50}
                      max={150}
                      value={p.printScale || 100}
                      onChange={(e) => updateProfile({ printScale: Number(e.target.value) || 100 })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                    />
                  </div>
                </div>

                {/* Margins */}
                <div className="pt-2 border-t border-[var(--border-subtle,#2A2A32)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase text-[var(--text-muted,#9CA0A8)]">Margins ({unit})</span>
                    <button
                      type="button"
                      onClick={() => updateProfile({ margins: { ...margins, locked: !margins.locked } })}
                      className="inline-flex items-center gap-1 text-[11px] text-[#9CA0A8] hover:text-white cursor-pointer"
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
                        <label className="block text-[10px] text-[#9CA0A8] mb-0.5">{m.label}</label>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          value={convertMmToUnit(margins[m.k], unit)}
                          onChange={(e) => updateMargin(m.k, convertUnitToMm(e.target.value, unit))}
                          className="w-full px-2 py-1 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Offsets */}
                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-subtle,#2A2A32)]">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#9CA0A8] mb-1">Horizontal Offset (mm)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={offsets.horizontalMm || 0}
                      onChange={(e) => updateProfile({ offsets: { ...offsets, horizontalMm: Number(e.target.value) || 0 } })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#9CA0A8] mb-1">Vertical Offset (mm)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={offsets.verticalMm || 0}
                      onChange={(e) => updateProfile({ offsets: { ...offsets, verticalMm: Number(e.target.value) || 0 } })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono text-[11px] text-[#9CA0A8]">
                  Printable Area: <strong className="text-[var(--text-primary,#F5F5F7)]">{area.printableWidthMm} × {area.printableHeightMm ?? 'AUTO'} mm</strong>
                </div>
              </div>
            )}

            {/* TYPOGRAPHY */}
            {activeTab === 'typography' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#9CA0A8] mb-1">Font Family</label>
                    <select
                      value={ty.fontFamily || 'Arial'}
                      onChange={(e) => updateTypography({ fontFamily: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)]"
                    >
                      {FONT_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#9CA0A8] mb-1">Text Color</label>
                    <input
                      type="color"
                      value={ty.textColor || '#000000'}
                      onChange={(e) => updateTypography({ textColor: e.target.value })}
                      className="w-full h-8 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] cursor-pointer"
                    />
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
                      <label className="block text-[10px] text-[#9CA0A8] mb-0.5">{f.label}</label>
                      <input
                        type="number"
                        step="0.5"
                        min={6}
                        max={32}
                        value={ty[f.k] ?? 12}
                        onChange={(e) => updateTypography({ [f.k]: Number(e.target.value) || 10 })}
                        className="w-full px-2 py-1 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] font-mono"
                      />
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
                    className="flex-1 px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)]"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl._id} value={tpl._id}>{tpl.name}{tpl.isBuiltIn ? ' (Built-in)' : ''}</option>
                    ))}
                  </select>
                  <button type="button" onClick={handleUndo} disabled={pastTemplates.length === 0} title="Undo" className="p-1.5 rounded border border-[#2A2A32] disabled:opacity-40 cursor-pointer"><Undo2 className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={handleRedo} disabled={futureTemplates.length === 0} title="Redo" className="p-1.5 rounded border border-[#2A2A32] disabled:opacity-40 cursor-pointer"><Redo2 className="w-3.5 h-3.5" /></button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#9CA0A8] mb-0.5">Logo (mm)</label>
                    <input type="number" min={10} max={120} value={st.logoWidthMm || 32} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, style: { ...tpl.style, logoWidthMm: Number(e.target.value) || 32 } }))} className="w-full px-2 py-1 rounded bg-[var(--surface-base,#111114)] border border-[#2A2A32] font-mono" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#9CA0A8] mb-0.5">Divider</label>
                    <select value={st.dividerStyle || 'solid'} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, style: { ...tpl.style, dividerStyle: e.target.value } }))} className="w-full px-2 py-1 rounded bg-[var(--surface-base,#111114)] border border-[#2A2A32]">
                      <option value="solid">Solid</option>
                      <option value="dashed">Dashed</option>
                      <option value="none">None</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#9CA0A8] mb-0.5">Cell Pad</label>
                    <input type="number" step="0.5" min={0.5} max={6} value={st.cellPaddingMm || 2} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, style: { ...tpl.style, cellPaddingMm: Number(e.target.value) || 2 } }))} className="w-full px-2 py-1 rounded bg-[var(--surface-base,#111114)] border border-[#2A2A32] font-mono" />
                  </div>
                </div>

                <div className="text-[10px] font-mono uppercase text-[#9CA0A8]">Drag sections to reorder</div>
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
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[var(--border-subtle,#2A2A32)] cursor-grab"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-[#9CA0A8] shrink-0" />
                        <span className="truncate font-medium">{sec.label || sec.type}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={sec.align || 'left'}
                          onChange={(e) => mutateTemplate((tpl) => ({
                            ...tpl,
                            sections: tpl.sections.map((s, i) => (i === idx ? { ...s, align: e.target.value } : s)),
                          }))}
                          className="text-[10px] px-1 py-0.5 rounded bg-[#1E1E24] border border-[#2A2A32]"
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
                          className="p-1 rounded hover:bg-[#1E1E24] cursor-pointer"
                        >
                          {sec.visible === false ? <EyeOff className="w-3.5 h-3.5 text-[#9CA0A8]" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Preprinted Stationery Mode */}
                <div className="pt-2 border-t border-[var(--border-subtle,#2A2A32)] space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(t.preprinted?.enabled)}
                      onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, preprinted: { ...(tpl.preprinted || {}), enabled: e.target.checked } }))}
                    />
                    <span className="font-semibold">Preprinted Stationery Mode</span>
                  </label>
                  {t.preprinted?.enabled && (
                    <div className="space-y-2 pl-4">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#2A2A32] bg-[#111114] cursor-pointer text-[11px]">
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
                      <label className="flex items-center gap-2 cursor-pointer text-[11px]">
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

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await invoicePrintService.duplicateTemplate(template._id);
                      setTemplates((l) => [...l, res.template]);
                      setTemplate(res.template);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#2A2A32] text-[11px] cursor-pointer"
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#2A2A32] text-[11px] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Restore Built-ins
                  </button>
                </div>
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
                    <label key={key} className="flex items-center gap-2 p-1.5 rounded bg-[var(--surface-base,#111114)] border border-[#2A2A32] cursor-pointer text-[11px]">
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
                  <label className="block text-[10px] font-mono uppercase text-[#9CA0A8] mb-1">Thank-You Message</label>
                  <input type="text" value={c.thankYouMessage || ''} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, content: { ...(tpl.content || {}), thankYouMessage: e.target.value } }))} className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[#2A2A32]" />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#9CA0A8] mb-1">Terms &amp; Conditions</label>
                  <textarea rows={2} value={c.termsAndConditions || ''} onChange={(e) => mutateTemplate((tpl) => ({ ...tpl, content: { ...(tpl.content || {}), termsAndConditions: e.target.value } }))} className="w-full px-2.5 py-1.5 rounded bg-[var(--surface-base,#111114)] border border-[#2A2A32]" />
                </div>
              </div>
            )}

            {/* PRINTER PROFILES */}
            {activeTab === 'profiles' && (
              <div className="space-y-2.5">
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#D62E1F] text-white font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> New Printer Profile
                </button>
                <div className="space-y-1.5">
                  {profiles.map((pr) => (
                    <div
                      key={pr._id}
                      onClick={() => setProfile(pr)}
                      className={`p-2.5 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                        profile?._id === pr._id ? 'border-[#D62E1F] bg-[#D62E1F]/10' : 'border-[#2A2A32] bg-[var(--surface-base,#111114)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold flex items-center gap-1.5 truncate">
                          {pr.name}
                          {pr.isDefault && <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px]">DEFAULT</span>}
                        </div>
                        <div className="text-[10px] font-mono text-[#9CA0A8]">
                          {pr.paper?.widthMm} × {pr.paper?.heightMode === 'AUTO' ? 'AUTO' : pr.paper?.heightMm} mm · {pr.paper?.format}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {!pr.isDefault && (
                          <button type="button" title="Set as default" onClick={async () => {
                            await invoicePrintService.setDefaultProfile(pr._id);
                            await loadData();
                          }} className="p-1 rounded hover:bg-[#1E1E24] cursor-pointer"><Star className="w-3.5 h-3.5 text-amber-400" /></button>
                        )}
                        <button type="button" title="Duplicate" onClick={async () => {
                          const res = await invoicePrintService.duplicateProfile(pr._id);
                          setProfiles((l) => [...l, res.profile]);
                        }} className="p-1 rounded hover:bg-[#1E1E24] cursor-pointer"><Copy className="w-3.5 h-3.5 text-[#9CA0A8]" /></button>
                        {!pr.isDefault && (
                          <button type="button" title="Archive" onClick={async () => {
                            await invoicePrintService.archiveProfile(pr._id);
                            await loadData();
                          }} className="p-1 rounded hover:bg-[#1E1E24] cursor-pointer"><Trash2 className="w-3.5 h-3.5 text-rose-400" /></button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Print Preview */}
        <div className="xl:col-span-7 bg-[#0B0B0E] border border-[#2A2A32] rounded-lg overflow-hidden">
          <div className="px-3 py-2 bg-[#16161A] border-b border-[#2A2A32] flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[11px] text-[#9CA0A8]">
              {area.widthMm} × {area.heightMode === 'AUTO' ? 'AUTO' : area.heightMm} mm · Scale {p.printScale || 100}%
            </div>
            <div className="flex items-center gap-1.5">
              <label className="inline-flex items-center gap-1 text-[11px] text-[#9CA0A8] cursor-pointer mr-1">
                <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} /> Guides
              </label>
              <label className="inline-flex items-center gap-1 text-[11px] text-[#9CA0A8] cursor-pointer mr-1">
                <input type="checkbox" checked={testPrintMode} onChange={(e) => setTestPrintMode(e.target.checked)} /> Calibration
              </label>
              <button type="button" onClick={() => setPreviewZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))} className="p-1 rounded border border-[#2A2A32] cursor-pointer"><ZoomOut className="w-3.5 h-3.5" /></button>
              <span className="font-mono text-[11px] w-10 text-center">{Math.round(previewZoom * 100)}%</span>
              <button type="button" onClick={() => setPreviewZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))} className="p-1 rounded border border-[#2A2A32] cursor-pointer"><ZoomIn className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => setPreviewZoom(1)} className="px-2 py-0.5 rounded border border-[#2A2A32] text-[10px] cursor-pointer">100%</button>
            </div>
          </div>

          {overflowWarning && (
            <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-300 text-[11px] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> {overflowWarning}
            </div>
          )}

          <div className="p-5 overflow-auto max-h-[680px] flex justify-center">
            <div
              style={{
                width: `${pxWidth}px`,
                height: `${pxHeight}px`,
                transform: `scale(${previewZoom})`,
                transformOrigin: 'top center',
              }}
              className="bg-white shadow-2xl border border-neutral-300 shrink-0"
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
