/**
 * chartTheme.js
 * -------------
 * Shared theme-aware palette helper for all SVG, bar, progress, and metric charts.
 */

export const getChartTheme = (resolvedTheme = 'dark') => {
  if (resolvedTheme === 'light') {
    return {
      isLight: true,
      text: '#0F172A',
      mutedText: '#596270',
      grid: '#DCE1E8',
      track: '#E9EDF2',
      accent: '#C8281D',
      accentHover: '#A81F16',
      accentSoft: 'rgba(200, 40, 29, 0.14)',
      barGradient: 'linear-gradient(to top, rgba(200, 40, 29, 0.72), #C8281D)',
      tooltipBg: '#0F172A',
      tooltipText: '#FFFFFF',
      tooltipBorder: '#334155',
      success: '#047857',
      warning: '#B45309',
      danger: '#B91C1C',
      info: '#1D4ED8',
    };
  }

  return {
    isLight: false,
    text: '#F5F5F7',
    mutedText: '#9CA0A8',
    grid: '#2A2A32',
    track: '#1E1E24',
    accent: '#F24B3D',
    accentHover: '#D62E1F',
    accentSoft: 'rgba(242, 75, 61, 0.20)',
    barGradient: 'linear-gradient(to top, rgba(214, 46, 31, 0.7), #F24B3D)',
    tooltipBg: '#111114',
    tooltipText: '#F5F5F7',
    tooltipBorder: '#2A2A32',
    success: '#34D399',
    warning: '#FBBF24',
    danger: '#F87171',
    info: '#60A5FA',
  };
};
