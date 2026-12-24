import React, { useState, useEffect } from 'react';
import { Plus, Save, Check, CreditCard, Tags, FileText, Globe, Printer, RotateCcw } from 'lucide-react';
import financeService from '../../../services/financeService.js';
import ThermalReceiptPreview from '../../../components/Finance/ThermalReceiptPreview.jsx';
import {
  DEFAULT_PRINTER_SETTINGS,
  buildPaymentReceiptHtml,
  paperSizeIdFromWidth,
  printDocumentHtml,
  saveCachedPrinterSettings,
} from '../../../services/printService.js';

const SAMPLE_TEST_RECEIPT = {
  receiptNumber: 'RCP-TEST-001',
  invoiceNumber: 'INV-TEST-001',
  date: new Date().toISOString(),
  branch: { name: 'Main Branch', city: 'Chennai', address: '123 Fitness Avenue', phone: '9876543210' },
  member: { name: 'Arun Kumar', clientId: '1001', phone: '9876500001' },
  service: 'Strength & Cardio — 3 Months',
  membershipPeriod: '01 Jan 2027 – 31 Mar 2027',
  paymentMethod: 'UPI',
  referenceNumber: 'UPI123456789',
  receivedBy: 'Front Desk',
  originalAmount: 3000,
  discountAmount: 300,
  taxRate: 18,
  taxAmount: 486,
  invoiceTotal: 3186,
  amountPaidNow: 2000,
  totalPaidToDate: 2000,
  balanceRemaining: 1186,
  status: 'PAID',
};

export default function FinanceConfigPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [config, setConfig] = useState(null);

  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');

  useEffect(() => {
    financeService
      .getConfig()
      .then((res) => {
        setConfig(res.config);
        const p = res.config?.invoiceSettings?.printerSettings || {};
        saveCachedPrinterSettings({
          ...DEFAULT_PRINTER_SETTINGS,
          ...p,
          receiptFooter: res.config?.invoiceSettings?.receiptFooter || DEFAULT_PRINTER_SETTINGS.receiptFooter,
        });
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  }, []);

  const handleSaveConfig = async (updatedConfig = config) => {
    setSaving(true);
    setNotice('');
    try {
      const res = await financeService.updateConfig({
        paymentMethods: updatedConfig.paymentMethods,
        expenseCategories: updatedConfig.expenseCategories,
        invoiceSettings: updatedConfig.invoiceSettings,
      });
      setConfig(res.config);
      const p = res.config?.invoiceSettings?.printerSettings || {};
      saveCachedPrinterSettings({
        ...DEFAULT_PRINTER_SETTINGS,
        ...p,
        receiptFooter: res.config?.invoiceSettings?.receiptFooter || DEFAULT_PRINTER_SETTINGS.receiptFooter,
      });
      setNotice('Finance & printer settings saved successfully.');
      setTimeout(() => setNotice(''), 3500);
    } catch (err) {
      alert(err.message || 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !config) {
    return <div className="h-64 rounded-lg bg-[var(--bg-card)] border border-[var(--border-primary)] animate-pulse" />;
  }

  const toggleMethod = (idx) => {
    const next = { ...config, paymentMethods: config.paymentMethods.map((m, i) => (i === idx ? { ...m, isActive: !m.isActive } : m)) };
    setConfig(next);
  };

  const updateMethodLabel = (idx, label) => {
    const next = { ...config, paymentMethods: config.paymentMethods.map((m, i) => (i === idx ? { ...m, label } : m)) };
    setConfig(next);
  };

  const addPaymentMethod = () => {
    if (!newMethodLabel.trim()) return;
    const code = newMethodLabel.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    if (config.paymentMethods.some((m) => m.code === code)) return;
    setConfig({
      ...config,
      paymentMethods: [...config.paymentMethods, { code, label: newMethodLabel.trim(), isActive: true }],
    });
    setNewMethodLabel('');
  };

  const toggleCategory = (idx) => {
    const next = { ...config, expenseCategories: config.expenseCategories.map((c, i) => (i === idx ? { ...c, isActive: !c.isActive } : c)) };
    setConfig(next);
  };

  const updateCategoryName = (idx, name) => {
    const next = { ...config, expenseCategories: config.expenseCategories.map((c, i) => (i === idx ? { ...c, name } : c)) };
    setConfig(next);
  };

  const addExpenseCategory = () => {
    if (!newCategoryName.trim()) return;
    if (config.expenseCategories.some((c) => c.name.toLowerCase() === newCategoryName.trim().toLowerCase())) return;
    setConfig({
      ...config,
      expenseCategories: [...config.expenseCategories, { name: newCategoryName.trim(), isActive: true }],
    });
    setNewCategoryName('');
  };

  const inv = config.invoiceSettings || {};

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold uppercase tracking-tight text-[var(--text-primary)]">
            FINANCE CONFIGURATION
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Manage payment methods, expense categories, invoice prefixes, GST options, and receipt formatting.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => handleSaveConfig(config)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold uppercase cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
          <Check className="w-4 h-4" />
          <span>{notice}</span>
        </div>
      )}

      {/* Payment Methods & Expense Categories */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] pb-3">
            <CreditCard className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Payment Methods</h3>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Add payment method (e.g. GPay)"
              value={newMethodLabel}
              onChange={(e) => setNewMethodLabel(e.target.value)}
              className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <button type="button" onClick={addPaymentMethod} className="px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-bold uppercase text-[var(--text-primary)] cursor-pointer">
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            {config.paymentMethods.map((m, idx) => (
              <div key={m.code} className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={m.label}
                  onChange={(e) => updateMethodLabel(idx, e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] flex-1"
                />
                <span className="text-[11px] font-mono text-[var(--text-muted)]">{m.code}</span>
                <button
                  type="button"
                  onClick={() => toggleMethod(idx)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase cursor-pointer border ${
                    m.isActive !== false
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-muted)]'
                  }`}
                >
                  {m.isActive !== false ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] pb-3">
            <Tags className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Expense Categories</h3>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Add expense category"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <button type="button" onClick={addExpenseCategory} className="px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-xs font-bold uppercase text-[var(--text-primary)] cursor-pointer">
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {config.expenseCategories.map((c, idx) => (
              <div key={`${c.name}-${idx}`} className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={c.name}
                  onChange={(e) => updateCategoryName(idx, e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F24B3D] focus:border-[#F24B3D] flex-1"
                />
                <button
                  type="button"
                  onClick={() => toggleCategory(idx)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase cursor-pointer border ${
                    c.isActive !== false
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-muted)]'
                  }`}
                >
                  {c.isActive !== false ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Invoice & Receipt Settings + Financial Defaults */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] pb-3">
            <FileText className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Invoice, GST &amp; Receipt Settings</h3>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Invoice Prefix</label>
              <input
                type="text"
                value={inv.prefix || 'MM'}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, prefix: e.target.value.toUpperCase() } })}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Receipt Prefix</label>
              <input
                type="text"
                value={inv.receiptPrefix || 'RCP'}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, receiptPrefix: e.target.value.toUpperCase() } })}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Sequence Start</label>
              <input
                type="number"
                min="1"
                value={inv.sequenceStart || 1}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, sequenceStart: Number(e.target.value) } })}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Default Due Days</label>
              <input
                type="number"
                min="0"
                value={inv.defaultDueDays ?? 7}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, defaultDueDays: Number(e.target.value) } })}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(inv.gstEnabled)}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, gstEnabled: e.target.checked } })}
                className="accent-[#F24B3D]"
              />
              <span className="font-semibold text-[var(--text-primary)]">Enable Optional GST</span>
            </label>
            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">GST Rate (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={inv.gstRate || 0}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, gstRate: Number(e.target.value) } })}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">GSTIN (Optional)</label>
              <input
                type="text"
                value={inv.gstNumber || ''}
                onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, gstNumber: e.target.value } })}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Receipt Footer Text</label>
            <input
              type="text"
              value={inv.receiptFooter || ''}
              onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, receiptFooter: e.target.value } })}
              className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={inv.showBranchAddress !== false}
              onChange={(e) => setConfig({ ...config, invoiceSettings: { ...inv, showBranchAddress: e.target.checked } })}
              className="accent-[#F24B3D]"
            />
            <span className="text-[var(--text-muted)]">Print real branch address &amp; contact number from MongoDB on receipts</span>
          </label>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-4 text-xs">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] pb-3">
            <Globe className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Financial Defaults</h3>
          </div>
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
              <span className="text-[11px] font-mono text-[var(--text-muted)] block">TIMEZONE</span>
              <span className="font-bold text-[var(--text-primary)]">{config.defaults?.timezone || 'Asia/Kolkata'} (IST)</span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
              <span className="text-[11px] font-mono text-[var(--text-muted)] block">CURRENCY</span>
              <span className="font-bold text-[var(--text-primary)]">
                {config.defaults?.currency || 'INR'} ({config.defaults?.currencySymbol || '₹'})
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-primary)]">
              <span className="text-[11px] font-mono text-[var(--text-muted)] block">INVOICE NUMBER FORMAT</span>
              <span className="font-mono font-bold text-[var(--text-primary)]">{inv.prefix || 'MM'}-YYYY-0001</span>
            </div>
          </div>
        </div>
      </div>

      {/* Thermal Invoice & Printer Settings */}
      {(() => {
        const ps = { ...DEFAULT_PRINTER_SETTINGS, ...(inv.printerSettings || {}) };
        const updatePs = (patch) => {
          const nextPs = { ...ps, ...patch };
          setConfig({ ...config, invoiceSettings: { ...inv, printerSettings: nextPs } });
          saveCachedPrinterSettings({ ...nextPs, receiptFooter: inv.receiptFooter || DEFAULT_PRINTER_SETTINGS.receiptFooter });
        };
        const previewSettings = { ...ps, receiptFooter: inv.receiptFooter || DEFAULT_PRINTER_SETTINGS.receiptFooter };
        return (
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] pb-3">
              <div className="flex items-center gap-2.5">
                <Printer className="w-4 h-4 text-[var(--accent-primary)]" />
                <div>
                  <h3 className="text-sm font-bold uppercase text-[var(--text-primary)]">Invoice &amp; Thermal Printer Settings</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">Applies across all GymOS invoices, payment receipts, and renewals.</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const html = buildPaymentReceiptHtml(SAMPLE_TEST_RECEIPT, {
                      paperSize: paperSizeIdFromWidth(ps.defaultPaperWidth),
                      settings: previewSettings,
                    });
                    printDocumentHtml(html);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-primary)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Test Print
                </button>
                <button
                  type="button"
                  onClick={() => updatePs({ ...DEFAULT_PRINTER_SETTINGS })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-primary)] text-xs text-[var(--text-muted)] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Defaults
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Default Paper Width</label>
                    <select
                      value={ps.defaultPaperWidth || '80mm'}
                      onChange={(e) => updatePs({ defaultPaperWidth: e.target.value })}
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                    >
                      <option value="80mm">80mm Thermal (Default)</option>
                      <option value="58mm">58mm Thermal (Compact)</option>
                      <option value="A4">A4 Full Invoice</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Copies</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={ps.copies || 1}
                      onChange={(e) => updatePs({ copies: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })}
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    { key: 'showLogo', label: 'Show Gym Logo (Monochrome)' },
                    { key: 'showAddress', label: 'Show Gym / Branch Address' },
                    { key: 'showContact', label: 'Show Gym Contact Info' },
                    { key: 'showMemberPhone', label: 'Show Member Phone' },
                    { key: 'showMembershipValidity', label: 'Show Membership Validity' },
                    { key: 'showTaxBreakdown', label: 'Show Tax / GST Breakdown' },
                    { key: 'showPaymentMethod', label: 'Show Payment Method' },
                    { key: 'showOutstandingBalance', label: 'Show Outstanding Balance' },
                    { key: 'showPoweredBy', label: 'Show "Powered by GymOS"' },
                  ].map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2 p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ps[opt.key] !== false}
                        onChange={(e) => updatePs({ [opt.key]: e.target.checked })}
                        className="accent-[#F24B3D]"
                      />
                      <span className="text-[var(--text-secondary)]">{opt.label}</span>
                    </label>
                  ))}
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[var(--text-muted)] mb-1">Terms &amp; Conditions (Optional)</label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={ps.termsAndConditions || ''}
                    onChange={(e) => updatePs({ termsAndConditions: e.target.value })}
                    placeholder="e.g., Fees once paid are non-refundable and non-transferable."
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                  />
                </div>

                <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[11px] text-[var(--text-muted)] space-y-1">
                  <div className="font-semibold text-[var(--text-primary)]">Printer Setup Tips (For Sharp, Full-Width Output)</div>
                  <div>• Browser Print Dialog: set <strong>Margins → None</strong>, <strong>Scale → 100% (Default)</strong>, and disable <strong>Headers &amp; footers</strong>.</div>
                  <div>• Select matching paper roll (<strong>80mm</strong> or <strong>58mm</strong>) in your OS printer driver.</div>
                  <div>• If physical print still looks faint, increase <strong>Print Density / Darkness</strong> (and reduce print speed) in the thermal printer driver preferences.</div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="text-[11px] font-mono uppercase text-[var(--text-muted)] mb-2">Live Receipt Preview</div>
                <ThermalReceiptPreview
                  inline
                  kind="RECEIPT"
                  document={SAMPLE_TEST_RECEIPT}
                  settingsOverride={previewSettings}
                />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
