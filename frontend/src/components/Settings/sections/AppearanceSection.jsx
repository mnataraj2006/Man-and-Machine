import React, { useEffect, useMemo, useState } from 'react';
import { Check, Monitor, Moon, RotateCcw, Sparkles, Sun } from 'lucide-react';
import authService from '../../../services/auth.js';
import { useTheme } from '../../../context/ThemeContext.jsx';
import {
  CUSTOM_ACCENT_SWATCHES,
  HEX_COLOR_RE,
  THEME_PRESETS,
  computeAccentPalette,
  getThemePreset,
} from '../../../config/themePresets.js';
import {
  SettingsCard,
  SettingsRow,
  SettingsSectionHeader,
  SettingsStatusBanner,
  SettingsToggle,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../SettingsUI.jsx';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const THEME_MODES = [
  { value: 'light', label: 'Light', description: 'Clean daylight surfaces', icon: Sun },
  { value: 'dark', label: 'Dark', description: 'Low-light charcoal surfaces', icon: Moon },
  { value: 'system', label: 'System default', description: 'Follows device OS', icon: Monitor },
];

const SIDEBAR_MODES = [
  { value: 'match', label: 'Match current theme', description: 'Follows light or dark mode automatically' },
  { value: 'light', label: 'Light sidebar', description: 'Always use a crisp light navigation rail' },
  { value: 'dark', label: 'Dark sidebar', description: 'Always use a high-contrast dark navigation rail' },
];

function MiniWorkspacePreview({ mode, presetId, customAccent, sidebarAppearance }) {
  const preset = getThemePreset(presetId);
  const p = preset[mode === 'light' ? 'light' : 'dark'];
  const sbMode = sidebarAppearance === 'light' ? 'light' : sidebarAppearance === 'dark' ? 'dark' : mode;
  const sb = preset[sbMode === 'light' ? 'light' : 'dark'];
  const custom = HEX_COLOR_RE.test(customAccent) ? computeAccentPalette(customAccent, mode) : null;
  const accentSolid = custom ? custom.solid : p.accentSolid;
  const accentPrimary = custom ? custom.primary : p.accentPrimary;
  const accentFg = custom ? custom.foreground : p.accentForeground;
  const accentSoft = custom ? custom.soft : p.accentSoft;

  return (
    <div
      className="rounded-lg border overflow-hidden text-[10px] select-none"
      style={{ backgroundColor: p.bgPrimary, borderColor: p.borderPrimary, color: p.textPrimary }}
    >
      <div className="flex h-44">
        {/* Mini Sidebar */}
        <div
          className="w-24 p-2 flex flex-col justify-between border-r shrink-0"
          style={{ backgroundColor: sb.bgSidebar, borderColor: sb.borderPrimary, color: sb.textPrimary }}
        >
          <div className="space-y-1.5">
            <div className="font-bold tracking-tight text-[11px]" style={{ color: accentPrimary }}>
              GymOS
            </div>
            <div className="px-1.5 py-1 rounded text-[10px] font-medium" style={{ backgroundColor: accentSolid, color: accentFg }}>
              Dashboard
            </div>
            <div className="px-1.5 py-0.5 rounded opacity-75" style={{ color: sb.textSecondary }}>Members</div>
            <div className="px-1.5 py-0.5 rounded opacity-75" style={{ color: sb.textSecondary }}>Employees</div>
            <div className="px-1.5 py-0.5 rounded opacity-75" style={{ color: sb.textSecondary }}>Finance</div>
          </div>
          <div className="text-[9px] opacity-70" style={{ color: sb.textMuted }}>
            {preset.name}
          </div>
        </div>

        {/* Mini Workspace */}
        <div className="flex-1 p-2.5 space-y-2 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[11px]" style={{ color: p.textPrimary }}>Workspace Preview</div>
              <div className="text-[9px]" style={{ color: p.textMuted }}>Live token preview</div>
            </div>
            <span className="px-2 py-1 rounded text-[9px] font-semibold" style={{ backgroundColor: accentSolid, color: accentFg }}>
              Primary Action
            </span>
          </div>

          {/* Summary Cards + Mini Chart */}
          <div className="grid grid-cols-3 gap-1.5">
            <div className="p-1.5 rounded border" style={{ backgroundColor: p.bgCard, borderColor: p.borderPrimary }}>
              <div className="text-[9px]" style={{ color: p.textMuted }}>Active</div>
              <div className="font-bold text-xs" style={{ color: p.textPrimary }}>216</div>
            </div>
            <div className="p-1.5 rounded border" style={{ backgroundColor: p.bgCard, borderColor: p.borderPrimary }}>
              <div className="text-[9px]" style={{ color: p.textMuted }}>Revenue</div>
              <div className="font-bold text-xs" style={{ color: accentPrimary }}>₹1.4L</div>
            </div>
            <div className="p-1.5 rounded border flex items-end gap-0.5" style={{ backgroundColor: p.bgCard, borderColor: p.borderPrimary }}>
              {[40, 70, 55, 90, 65].map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-t"
                  style={{ height: `${Math.round((h / 100) * 20)}px`, backgroundColor: i === 3 ? accentPrimary : accentSoft }}
                />
              ))}
            </div>
          </div>

          {/* Mini Table + Status */}
          <div className="rounded border overflow-hidden" style={{ backgroundColor: p.bgCard, borderColor: p.borderPrimary }}>
            <div className="px-2 py-1 flex items-center justify-between border-b text-[9px]" style={{ backgroundColor: p.bgElevated, borderColor: p.borderSecondary, color: p.textMuted }}>
              <span>Member</span>
              <span>Status</span>
            </div>
            <div className="px-2 py-1 flex items-center justify-between text-[9px]">
              <span style={{ color: p.textPrimary }}>Aarav Kumar</span>
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-medium">Active</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AppearanceSection() {
  const currentUser = authService.getUser();
  const canSetGymDefault = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(currentUser?.role);

  const {
    theme,
    resolvedTheme,
    systemTheme,
    appearance,
    gymDefaultAppearance,
    isSaving,
    saveStatus,
    error,
    setTheme,
    updateAppearance,
    resetAppearance,
    restoreGymDefault,
  } = useTheme();

  const [previewPreset, setPreviewPreset] = useState(appearance.preset || 'classic');
  const [customHexInput, setCustomHexInput] = useState(appearance.customAccentColor || '');
  const [hexError, setHexError] = useState('');
  const [gymDefaultBusy, setGymDefaultBusy] = useState(false);
  const [gymDefaultMsg, setGymDefaultMsg] = useState('');

  useEffect(() => {
    setPreviewPreset(appearance.preset || 'classic');
    setCustomHexInput(appearance.customAccentColor || '');
  }, [appearance.preset, appearance.customAccentColor]);

  const hasPendingPreset = previewPreset !== (appearance.preset || 'classic');
  const customContrast = useMemo(() => {
    if (!customHexInput || !HEX_COLOR_RE.test(customHexInput)) return null;
    return computeAccentPalette(customHexInput, resolvedTheme);
  }, [customHexInput, resolvedTheme]);

  const handleApplyPreset = async () => {
    setHexError('');
    setCustomHexInput('');
    await updateAppearance({ preset: previewPreset, customAccentColor: '' });
  };

  const handleApplyCustomAccent = async (hex) => {
    setHexError('');
    if (!hex) {
      setCustomHexInput('');
      await updateAppearance({ customAccentColor: '' });
      return;
    }
    const clean = hex.startsWith('#') ? hex.toUpperCase() : `#${hex.toUpperCase()}`;
    if (!HEX_COLOR_RE.test(clean)) {
      setHexError('Enter a valid 6-digit hex color (e.g., #1D4ED8).');
      return;
    }
    const palette = computeAccentPalette(clean, resolvedTheme);
    if (!palette?.isAccessible) {
      setHexError('This color does not meet WCAG AA text contrast (4.5:1) with white or dark text. Choose a richer or deeper shade.');
      return;
    }
    setCustomHexInput(clean);
    await updateAppearance({ customAccentColor: clean });
  };

  const handleSaveGymDefault = async () => {
    setGymDefaultBusy(true);
    setGymDefaultMsg('');
    try {
      const token = authService.getToken() || localStorage.getItem('mm_auth_token') || '';
      const res = await fetch(`${API_BASE_URL}/admin/tenant-config/workspace-appearance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          theme,
          preset: previewPreset,
          customAccentColor: appearance.customAccentColor || '',
          sidebarAppearance: appearance.sidebarAppearance || 'match',
          density: appearance.density,
          fontSize: appearance.fontSize,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Failed to save gym default appearance.');
      setGymDefaultMsg('Saved as the default workspace appearance for new users in your gym.');
    } catch (err) {
      setHexError(err.message || 'Unable to save gym default appearance.');
    } finally {
      setGymDefaultBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="Appearance"
        description="Personalize your GymOS theme, accent color, sidebar appearance, and display density."
        action={
          isSaving ? (
            <span className="text-xs text-[var(--text-muted)]">Saving...</span>
          ) : saveStatus && !error ? (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--success)]">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          ) : null
        }
      />
      <SettingsStatusBanner error={error || hexError} success={gymDefaultMsg} />

      {/* 1. Theme Mode */}
      <SettingsCard
        title="Theme Mode"
        description={theme === 'system' ? `Currently following OS (${systemTheme}).` : 'Choose light, dark, or system default.'}
      >
        <div role="radiogroup" aria-label="Theme mode" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {THEME_MODES.map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme(opt.value)}
                className={`flex items-start gap-3 p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    active ? 'bg-[var(--accent-solid)] text-white' : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">{opt.label}</div>
                  <div className="text-xs text-[var(--text-muted)]">{opt.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      </SettingsCard>

      {/* 2. Theme Collection & Live Preview */}
      <SettingsCard
        title="Theme Collection"
        description={
          appearance.customAccentColor
            ? `Custom accent ${appearance.customAccentColor} is currently overriding preset accents. Applying a new theme will reset it.`
            : 'Select a curated workspace palette and preview it live before applying.'
        }
        action={
          hasPendingPreset && (
            <button type="button" onClick={handleApplyPreset} className={btnPrimaryCls}>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Apply Theme</span>
            </button>
          )
        }
      >
        <MiniWorkspacePreview
          mode={resolvedTheme}
          presetId={previewPreset}
          customAccent={hasPendingPreset ? '' : customHexInput}
          sidebarAppearance={appearance.sidebarAppearance}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
          {THEME_PRESETS.map((preset) => {
            const isApplied = (appearance.preset || 'classic') === preset.id;
            const isPreviewed = previewPreset === preset.id;
            const pv = preset[resolvedTheme === 'light' ? 'light' : 'dark'];

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setPreviewPreset(preset.id)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer space-y-2 ${
                  isPreviewed
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">{preset.name}</span>
                  {isApplied && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--accent-solid)] text-white">
                      <Check className="w-2.5 h-2.5" /> Active
                    </span>
                  )}
                </div>

                {/* Miniature card preview bar */}
                <div className="h-7 rounded border flex items-center gap-1.5 px-2" style={{ backgroundColor: pv.bgPrimary, borderColor: pv.borderPrimary }}>
                  <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: pv.bgSidebar }} />
                  <span className="flex-1 h-2 rounded-sm" style={{ backgroundColor: pv.bgCard }} />
                  <span className="w-5 h-2.5 rounded-sm" style={{ backgroundColor: pv.accentSolid }} />
                </div>

                <p className="text-[11px] text-[var(--text-muted)] leading-snug">{preset.description}</p>

                <div className="flex items-center gap-1.5">
                  {preset.swatches.map((hex) => (
                    <span
                      key={hex}
                      className="w-3.5 h-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </SettingsCard>

      {/* 3. Custom Accent Color */}
      <SettingsCard
        title="Custom Accent Color"
        description="Optionally override the primary accent color while maintaining accessible contrast."
        action={
          appearance.customAccentColor && (
            <button type="button" onClick={() => handleApplyCustomAccent('')} className={btnSecondaryCls}>
              Reset to theme accent
            </button>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {CUSTOM_ACCENT_SWATCHES.map((sw) => {
            const active = appearance.customAccentColor?.toUpperCase() === sw.hex;
            return (
              <button
                key={sw.hex}
                type="button"
                title={sw.label}
                aria-label={`Accent ${sw.label}`}
                onClick={() => handleApplyCustomAccent(sw.hex)}
                className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                  active ? 'scale-110 border-[var(--text-primary)]' : 'border-transparent'
                }`}
                style={{ backgroundColor: sw.hex }}
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <input
            type="color"
            aria-label="Pick custom accent color"
            value={HEX_COLOR_RE.test(customHexInput) ? customHexInput : '#D62E1F'}
            onChange={(e) => setCustomHexInput(e.target.value.toUpperCase())}
            className="h-9 w-12 rounded border border-[var(--border-primary)] bg-transparent cursor-pointer"
          />
          <input
            type="text"
            value={customHexInput}
            onChange={(e) => setCustomHexInput(e.target.value.toUpperCase())}
            placeholder="#1D4ED8"
            maxLength={7}
            className={`${inputCls} w-32 font-mono`}
          />
          <button
            type="button"
            onClick={() => handleApplyCustomAccent(customHexInput)}
            className={btnSecondaryCls}
          >
            Apply Accent
          </button>
          {customContrast && (
            <span className={`text-xs ${customContrast.isAccessible ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
              Contrast: {Math.max(customContrast.whiteContrast, customContrast.darkContrast).toFixed(1)}:1{' '}
              {customContrast.isAccessible ? '(WCAG AA pass)' : '(Low contrast)'}
            </span>
          )}
        </div>
      </SettingsCard>

      {/* 4. Sidebar Appearance */}
      <SettingsCard
        title="Sidebar Appearance"
        description="Customize sidebar contrast independently without changing your navigation order or pinned items."
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {SIDEBAR_MODES.map((opt) => {
            const active = (appearance.sidebarAppearance || 'match') === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateAppearance({ sidebarAppearance: opt.value })}
                className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">{opt.label}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{opt.description}</div>
              </button>
            );
          })}
        </div>
      </SettingsCard>

      {/* 5. Display & Accessibility */}
      <SettingsCard title="Display & Accessibility" description="Spacing, text scale, sidebar default, and motion preferences.">
        <SettingsRow label="Display density" description="Choose comfortable spacing or compact layouts." htmlFor="app-density">
          <select
            id="app-density"
            value={appearance.density}
            onChange={(e) => updateAppearance({ density: e.target.value })}
            className={`${inputCls} w-40`}
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </SettingsRow>

        <SettingsRow label="Interface text size" description="Adjust base typography size." htmlFor="app-font">
          <select
            id="app-font"
            value={appearance.fontSize}
            onChange={(e) => updateAppearance({ fontSize: e.target.value })}
            className={`${inputCls} w-40`}
          >
            <option value="small">Small</option>
            <option value="default">Default</option>
            <option value="large">Large</option>
          </select>
        </SettingsRow>

        <SettingsRow label="Default sidebar state" description="Initial sidebar state on desktop." htmlFor="app-sidebar">
          <select
            id="app-sidebar"
            value={appearance.sidebarCollapsed ? 'collapsed' : 'expanded'}
            onChange={(e) => updateAppearance({ sidebarCollapsed: e.target.value === 'collapsed' })}
            className={`${inputCls} w-40`}
          >
            <option value="expanded">Expanded</option>
            <option value="collapsed">Collapsed</option>
          </select>
        </SettingsRow>

        <SettingsRow label="Reduced animations" description="Minimize transitions and motion effects." htmlFor="app-motion">
          <SettingsToggle
            id="app-motion"
            label="Reduced animations"
            checked={appearance.reducedMotion}
            onChange={(v) => updateAppearance({ reducedMotion: v })}
          />
        </SettingsRow>
      </SettingsCard>

      {/* 6. Reset & Gym Default */}
      <SettingsCard
        title="Reset & Gym Default"
        description="Resetting appearance preserves your sidebar navigation order, pinned items, and dashboard widgets."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={resetAppearance} className={btnSecondaryCls}>
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Appearance</span>
          </button>

          {gymDefaultAppearance && (
            <button type="button" onClick={restoreGymDefault} className={btnSecondaryCls}>
              <span>Restore Gym Default</span>
            </button>
          )}

          {canSetGymDefault && (
            <button
              type="button"
              disabled={gymDefaultBusy}
              onClick={handleSaveGymDefault}
              className={btnSecondaryCls}
            >
              <span>{gymDefaultBusy ? 'Saving...' : 'Set Current as Gym Default'}</span>
            </button>
          )}
        </div>
      </SettingsCard>
    </div>
  );
}
