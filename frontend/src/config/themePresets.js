export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function relativeLuminance({ r, g, b }) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastRatio(hex1, hex2) {
  const c1 = hexToRgb(hex1);
  const c2 = hexToRgb(hex2);
  if (!c1 || !c2) return 1;
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function adjustHex(hex, amount) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(rgb.r + amount).toString(16).padStart(2, '0');
  const g = clamp(rgb.g + amount).toString(16).padStart(2, '0');
  const b = clamp(rgb.b + amount).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`.toUpperCase();
}

export function computeAccentPalette(hex, resolvedMode = 'dark') {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const normalized = `#${String(hex).replace('#', '').toUpperCase()}`;
  const whiteContrast = getContrastRatio(normalized, '#FFFFFF');
  const darkContrast = getContrastRatio(normalized, '#09090B');
  const foreground = whiteContrast >= 4.5 ? '#FFFFFF' : darkContrast >= 4.5 ? '#09090B' : '#FFFFFF';
  const hover = adjustHex(normalized, -24);
  const primary =
    resolvedMode === 'light'
      ? getContrastRatio(normalized, '#FFFFFF') >= 4.5
        ? normalized
        : adjustHex(normalized, -40)
      : getContrastRatio(normalized, '#16161A') >= 4.5
      ? normalized
      : adjustHex(normalized, 40);
  const soft = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${resolvedMode === 'light' ? '0.11' : '0.15'})`;
  const barStart = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.68)`;

  return {
    solid: normalized,
    primary,
    hover,
    soft,
    foreground,
    barStart,
    barEnd: primary,
    whiteContrast,
    darkContrast,
    isAccessible: Math.max(whiteContrast, darkContrast) >= 4.5,
  };
}

export const CUSTOM_ACCENT_SWATCHES = [
  { label: 'Crimson', hex: '#D62E1F' },
  { label: 'Cobalt', hex: '#1D4ED8' },
  { label: 'Emerald', hex: '#047857' },
  { label: 'Indigo', hex: '#4F46E5' },
  { label: 'Copper', hex: '#B45309' },
  { label: 'Violet', hex: '#6D28D9' },
  { label: 'Teal', hex: '#0F766E' },
  { label: 'Slate', hex: '#334155' },
];

export const THEME_PRESETS = [
  {
    id: 'classic',
    name: 'GymOS Classic',
    description: 'Signature crimson accent with crisp architectural surfaces.',
    swatches: ['#D62E1F', '#16161A', '#F4F6F8'],
    light: {
      bgPrimary: '#F4F6F8',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#F8FAFC',
      bgMuted: '#ECEFF4',
      bgHover: '#F1F5F9',
      bgSidebar: '#FFFFFF',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#596270',
      borderPrimary: '#DCE1E8',
      borderSecondary: '#E9EDF2',
      accentSolid: '#D62E1F',
      accentPrimary: '#C8281D',
      accentHover: '#B52115',
      accentSoft: 'rgba(214, 46, 31, 0.10)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#09090B',
      bgSecondary: '#111114',
      bgCard: '#16161A',
      bgElevated: '#1E1E24',
      bgMuted: '#26262E',
      bgHover: '#24242C',
      bgSidebar: '#111114',
      textPrimary: '#F5F5F7',
      textSecondary: '#C2C5CC',
      textMuted: '#9CA0A8',
      borderPrimary: '#2A2A32',
      borderSecondary: '#202027',
      accentSolid: '#D62E1F',
      accentPrimary: '#F24B3D',
      accentHover: '#BD2417',
      accentSoft: 'rgba(214, 46, 31, 0.14)',
      accentForeground: '#FFFFFF',
    },
  },
  {
    id: 'executive-blue',
    name: 'Executive Blue',
    description: 'Professional navy and cobalt blue palette for multi-branch operations.',
    swatches: ['#1D4ED8', '#0F172A', '#F1F5F9'],
    light: {
      bgPrimary: '#F1F5F9',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#F8FAFC',
      bgMuted: '#E2E8F0',
      bgHover: '#E2E8F0',
      bgSidebar: '#FFFFFF',
      textPrimary: '#0F172A',
      textSecondary: '#334155',
      textMuted: '#64748B',
      borderPrimary: '#CBD5E1',
      borderSecondary: '#E2E8F0',
      accentSolid: '#1D4ED8',
      accentPrimary: '#1D4ED8',
      accentHover: '#1E40AF',
      accentSoft: 'rgba(29, 78, 216, 0.10)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#090D16',
      bgSecondary: '#0F1624',
      bgCard: '#131C2E',
      bgElevated: '#1B263B',
      bgMuted: '#23314B',
      bgHover: '#1E293B',
      bgSidebar: '#0D1320',
      textPrimary: '#F1F5F9',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8',
      borderPrimary: '#24324A',
      borderSecondary: '#1B263B',
      accentSolid: '#2563EB',
      accentPrimary: '#60A5FA',
      accentHover: '#1D4ED8',
      accentSoft: 'rgba(59, 130, 246, 0.16)',
      accentForeground: '#FFFFFF',
    },
  },
  {
    id: 'forest-green',
    name: 'Forest Green',
    description: 'Refined wellness green palette with calm natural contrast.',
    swatches: ['#047857', '#0F1A17', '#F2F7F5'],
    light: {
      bgPrimary: '#F2F7F5',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#F6FAF8',
      bgMuted: '#E4EFEA',
      bgHover: '#EAF3EE',
      bgSidebar: '#FFFFFF',
      textPrimary: '#0F1F1A',
      textSecondary: '#375248',
      textMuted: '#546E64',
      borderPrimary: '#D1E2DA',
      borderSecondary: '#E4EFEA',
      accentSolid: '#047857',
      accentPrimary: '#047857',
      accentHover: '#065F46',
      accentSoft: 'rgba(4, 120, 87, 0.11)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#08100E',
      bgSecondary: '#0E1815',
      bgCard: '#13201C',
      bgElevated: '#1A2B26',
      bgMuted: '#223630',
      bgHover: '#1E302A',
      bgSidebar: '#0C1512',
      textPrimary: '#F0F7F4',
      textSecondary: '#C2D6CE',
      textMuted: '#8FA89F',
      borderPrimary: '#243A33',
      borderSecondary: '#1A2B26',
      accentSolid: '#059669',
      accentPrimary: '#34D399',
      accentHover: '#047857',
      accentSoft: 'rgba(16, 185, 129, 0.16)',
      accentForeground: '#FFFFFF',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Deep charcoal and indigo-slate theme engineered for low-glare focus.',
    swatches: ['#4F46E5', '#0B0B12', '#EEF2FF'],
    light: {
      bgPrimary: '#F3F4FA',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#F7F8FD',
      bgMuted: '#E6E8F5',
      bgHover: '#ECEEF9',
      bgSidebar: '#FFFFFF',
      textPrimary: '#111322',
      textSecondary: '#434766',
      textMuted: '#636888',
      borderPrimary: '#D8DCF0',
      borderSecondary: '#EAEBF6',
      accentSolid: '#4F46E5',
      accentPrimary: '#4338CA',
      accentHover: '#3730A3',
      accentSoft: 'rgba(79, 70, 229, 0.10)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#07070C',
      bgSecondary: '#0E0E16',
      bgCard: '#13131E',
      bgElevated: '#1A1A28',
      bgMuted: '#222234',
      bgHover: '#202030',
      bgSidebar: '#0B0B12',
      textPrimary: '#F4F4FA',
      textSecondary: '#C6C8DB',
      textMuted: '#9295B0',
      borderPrimary: '#27273B',
      borderSecondary: '#1D1D2D',
      accentSolid: '#4F46E5',
      accentPrimary: '#818CF8',
      accentHover: '#4338CA',
      accentSoft: 'rgba(99, 102, 241, 0.16)',
      accentForeground: '#FFFFFF',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'Minimal neutral monochrome appearance with sharp typographic clarity.',
    swatches: ['#27272A', '#18181B', '#F4F4F5'],
    light: {
      bgPrimary: '#F4F4F5',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#FAFAFA',
      bgMuted: '#E4E4E7',
      bgHover: '#F4F4F5',
      bgSidebar: '#FFFFFF',
      textPrimary: '#18181B',
      textSecondary: '#3F3F46',
      textMuted: '#71717A',
      borderPrimary: '#D4D4D8',
      borderSecondary: '#E4E4E7',
      accentSolid: '#18181B',
      accentPrimary: '#27272A',
      accentHover: '#09090B',
      accentSoft: 'rgba(24, 24, 27, 0.08)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#0A0A0B',
      bgSecondary: '#121214',
      bgCard: '#18181B',
      bgElevated: '#212125',
      bgMuted: '#27272A',
      bgHover: '#27272C',
      bgSidebar: '#101012',
      textPrimary: '#FAFAFA',
      textSecondary: '#D4D4D8',
      textMuted: '#A1A1AA',
      borderPrimary: '#2E2E33',
      borderSecondary: '#232328',
      accentSolid: '#3F3F46',
      accentPrimary: '#E4E4E7',
      accentHover: '#52525B',
      accentSoft: 'rgba(228, 228, 231, 0.12)',
      accentForeground: '#FFFFFF',
    },
  },
  {
    id: 'copper',
    name: 'Copper',
    description: 'Warm bronze and copper accents paired with balanced stone neutrals.',
    swatches: ['#B45309', '#171412', '#F7F4F1'],
    light: {
      bgPrimary: '#F7F4F1',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#FAF8F6',
      bgMuted: '#EDE7E1',
      bgHover: '#F2ECE6',
      bgSidebar: '#FFFFFF',
      textPrimary: '#1C1917',
      textSecondary: '#57534E',
      textMuted: '#78716C',
      borderPrimary: '#E2DAD2',
      borderSecondary: '#EFEAE4',
      accentSolid: '#B45309',
      accentPrimary: '#B45309',
      accentHover: '#92400E',
      accentSoft: 'rgba(180, 83, 9, 0.10)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#0C0A09',
      bgSecondary: '#14110F',
      bgCard: '#1A1614',
      bgElevated: '#231E1B',
      bgMuted: '#2C2622',
      bgHover: '#27221E',
      bgSidebar: '#120F0D',
      textPrimary: '#FAF5F0',
      textSecondary: '#D6CEC6',
      textMuted: '#A89F96',
      borderPrimary: '#302924',
      borderSecondary: '#241F1B',
      accentSolid: '#B45309',
      accentPrimary: '#F59E0B',
      accentHover: '#92400E',
      accentSoft: 'rgba(217, 119, 6, 0.16)',
      accentForeground: '#FFFFFF',
    },
  },
  {
    id: 'royal-violet',
    name: 'Royal Violet',
    description: 'Sophisticated violet accents with crisp modern contrast.',
    swatches: ['#6D28D9', '#110E1B', '#F5F3FA'],
    light: {
      bgPrimary: '#F5F3FA',
      bgSecondary: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgElevated: '#F9F7FC',
      bgMuted: '#EBE6F5',
      bgHover: '#F0ECF8',
      bgSidebar: '#FFFFFF',
      textPrimary: '#171126',
      textSecondary: '#4B4263',
      textMuted: '#6E6488',
      borderPrimary: '#DDD6EE',
      borderSecondary: '#ECE7F6',
      accentSolid: '#6D28D9',
      accentPrimary: '#6D28D9',
      accentHover: '#5B21B6',
      accentSoft: 'rgba(109, 40, 217, 0.10)',
      accentForeground: '#FFFFFF',
    },
    dark: {
      bgPrimary: '#09080F',
      bgSecondary: '#100E19',
      bgCard: '#151221',
      bgElevated: '#1D192D',
      bgMuted: '#252039',
      bgHover: '#221D34',
      bgSidebar: '#0E0C16',
      textPrimary: '#F5F3FF',
      textSecondary: '#CEC8E4',
      textMuted: '#9B93B8',
      borderPrimary: '#2D2742',
      borderSecondary: '#221D33',
      accentSolid: '#7C3AED',
      accentPrimary: '#A78BFA',
      accentHover: '#6D28D9',
      accentSoft: 'rgba(139, 92, 246, 0.16)',
      accentForeground: '#FFFFFF',
    },
  },
];

export function getThemePreset(presetId) {
  return THEME_PRESETS.find((p) => p.id === presetId) || THEME_PRESETS[0];
}

export function applyThemeTokensToRoot({
  root,
  active,
  resolvedTheme,
  presetId = 'classic',
  customAccentColor = '',
  sidebarAppearance = 'match',
}) {
  if (!root) return;
  const vars = [
    '--bg-primary', '--bg-secondary', '--bg-card', '--bg-elevated', '--bg-muted', '--bg-hover',
    '--bg-sidebar', '--text-primary', '--text-secondary', '--text-muted',
    '--border-primary', '--border-secondary',
    '--accent-primary', '--accent-solid', '--accent-hover', '--accent-soft', '--accent-foreground',
    '--chart-bar-start', '--chart-bar-end',
    '--sidebar-bg', '--sidebar-text', '--sidebar-muted', '--sidebar-border', '--sidebar-hover',
  ];

  if (!active) {
    vars.forEach((v) => root.style.removeProperty(v));
    delete root.dataset.themePreset;
    delete root.dataset.sidebarTheme;
    return;
  }

  const preset = getThemePreset(presetId);
  const mode = resolvedTheme === 'light' ? 'light' : 'dark';
  const p = preset[mode];

  root.dataset.themePreset = preset.id;
  root.dataset.sidebarTheme = sidebarAppearance || 'match';

  root.style.setProperty('--bg-primary', p.bgPrimary);
  root.style.setProperty('--bg-secondary', p.bgSecondary);
  root.style.setProperty('--bg-card', p.bgCard);
  root.style.setProperty('--bg-elevated', p.bgElevated);
  root.style.setProperty('--bg-muted', p.bgMuted);
  root.style.setProperty('--bg-hover', p.bgHover);
  root.style.setProperty('--bg-sidebar', p.bgSidebar);
  root.style.setProperty('--text-primary', p.textPrimary);
  root.style.setProperty('--text-secondary', p.textSecondary);
  root.style.setProperty('--text-muted', p.textMuted);
  root.style.setProperty('--border-primary', p.borderPrimary);
  root.style.setProperty('--border-secondary', p.borderSecondary);

  const customPalette = HEX_COLOR_RE.test(customAccentColor)
    ? computeAccentPalette(customAccentColor, mode)
    : null;

  const accentSolid = customPalette ? customPalette.solid : p.accentSolid;
  const accentPrimary = customPalette ? customPalette.primary : p.accentPrimary;
  const accentHover = customPalette ? customPalette.hover : p.accentHover;
  const accentSoft = customPalette ? customPalette.soft : p.accentSoft;
  const accentFg = customPalette ? customPalette.foreground : p.accentForeground;

  root.style.setProperty('--accent-solid', accentSolid);
  root.style.setProperty('--accent-primary', accentPrimary);
  root.style.setProperty('--accent-hover', accentHover);
  root.style.setProperty('--accent-soft', accentSoft);
  root.style.setProperty('--accent-foreground', accentFg);
  root.style.setProperty('--chart-bar-start', customPalette ? customPalette.barStart : accentSoft);
  root.style.setProperty('--chart-bar-end', accentPrimary);

  const sidebarMode =
    sidebarAppearance === 'light' ? 'light' : sidebarAppearance === 'dark' ? 'dark' : mode;
  const sb = preset[sidebarMode];
  root.style.setProperty('--sidebar-bg', sb.bgSidebar);
  root.style.setProperty('--sidebar-text', sb.textPrimary);
  root.style.setProperty('--sidebar-muted', sb.textMuted);
  root.style.setProperty('--sidebar-border', sb.borderPrimary);
  root.style.setProperty('--sidebar-hover', sb.bgHover);
}
