import React from 'react';
import { DEFAULT_SAAS_BRAND } from '../../config/branding.js';

const SIZE_STYLES = {
  sm: {
    wordmark: 'text-xl',
    barHeight: 'h-[2.5px]',
    subtitle: 'text-[11px]',
    iconBox: 'w-8 h-8 text-sm rounded-lg',
    tenantLogo: 'w-7 h-7 rounded-md',
    tenantText: 'text-sm',
  },
  md: {
    wordmark: 'text-2xl',
    barHeight: 'h-[3px]',
    subtitle: 'text-[11px]',
    iconBox: 'w-9 h-9 text-base rounded-lg',
    tenantLogo: 'w-8 h-8 rounded-lg',
    tenantText: 'text-base',
  },
  lg: {
    wordmark: 'text-3xl',
    barHeight: 'h-[3.5px]',
    subtitle: 'text-xs',
    iconBox: 'w-10 h-10 text-lg rounded-xl',
    tenantLogo: 'w-9 h-9 rounded-lg',
    tenantText: 'text-lg',
  },
};

/**
 * Concept 2 — Minimal Wordmark Brand Component.
 * Centralizes SaaS branding (`GymOS` via DEFAULT_SAAS_BRAND) and preserves tenant white-labeling.
 */
export default function BrandLogo({
  variant = 'horizontal', // 'horizontal' | 'compact' | 'icon'
  theme = 'auto', // 'auto' | 'dark' | 'light'
  size = 'md', // 'sm' | 'md' | 'lg'
  subtitle = '',
  tenantBrand = null,
  className = '',
}) {
  const s = SIZE_STYLES[size] || SIZE_STYLES.md;

  const customName =
    tenantBrand?.name ||
    (tenantBrand?.appName && tenantBrand.appName !== DEFAULT_SAAS_BRAND.appName ? tenantBrand.appName : '');
  const customLogoUrl = tenantBrand?.logoUrl || null;
  const isCustomTenant = Boolean((customName && customName !== DEFAULT_SAAS_BRAND.appName) || customLogoUrl);

  const leadColor =
    theme === 'light'
      ? 'text-[#111114]'
      : theme === 'dark'
      ? 'text-[#F5F5F7]'
      : 'text-[var(--text-primary,#F5F5F7)]';

  const accentColor =
    theme === 'light'
      ? 'text-[#D62E1F]'
      : theme === 'dark'
      ? 'text-[#F24B3D]'
      : 'text-[var(--accent-primary,#F24B3D)]';

  const barBg =
    theme === 'light'
      ? 'bg-[#D62E1F]'
      : theme === 'dark'
      ? 'bg-[#F24B3D]'
      : 'bg-[var(--accent-primary,#F24B3D)]';

  const subtitleColor =
    theme === 'light'
      ? 'text-[#475569]'
      : theme === 'dark'
      ? 'text-[#9CA0A8]'
      : 'text-[var(--text-muted,#9CA0A8)]';

  // Icon-only mark (uses a clean minimal container as required for icon-only contexts)
  if (variant === 'icon') {
    if (customLogoUrl) {
      return (
        <img
          src={customLogoUrl}
          alt={customName || DEFAULT_SAAS_BRAND.appName}
          className={`${s.iconBox} object-cover shrink-0 ${className}`}
        />
      );
    }
    const bgBorder =
      theme === 'light'
        ? 'bg-white border-[#DCE1E8] text-[#111114]'
        : 'bg-[#111114] border-[#2A2A32] text-[#F5F5F7]';
    const leadChar = (customName || DEFAULT_SAAS_BRAND.wordmarkLead).charAt(0).toUpperCase();
    const accentChar = customName ? '' : DEFAULT_SAAS_BRAND.wordmarkAccent.charAt(0).toUpperCase();
    return (
      <span
        role="img"
        aria-label={customName || DEFAULT_SAAS_BRAND.appName}
        className={`inline-flex flex-col items-center justify-center border shrink-0 select-none ${s.iconBox} ${bgBorder} ${className}`}
      >
        <span className="font-extrabold tracking-tight leading-none" style={{ fontFamily: "'Barlow', sans-serif" }}>
          <span>{leadChar}</span>
          {accentChar && <span className={accentColor}>{accentChar}</span>}
        </span>
        <span className={`w-3.5 h-[2px] rounded-full mt-0.5 ${barBg}`} aria-hidden="true" />
      </span>
    );
  }

  // Tenant white-label override (preserves tenant logo & name without generic dumbbell icons)
  if (isCustomTenant) {
    const displayName = customName || DEFAULT_SAAS_BRAND.appName;
    return (
      <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
        {customLogoUrl && (
          <img
            src={customLogoUrl}
            alt={displayName}
            className={`${s.tenantLogo} object-cover shrink-0`}
          />
        )}
        <span className="flex flex-col min-w-0">
          <span
            className={`font-extrabold tracking-tight truncate leading-none ${s.tenantText} ${leadColor}`}
            style={{ fontFamily: "'Barlow', sans-serif", ...(theme === 'dark' ? { color: '#FFFFFF' } : {}) }}
          >
            {displayName}
          </span>
          {subtitle && (
            <span className={`${s.subtitle} font-medium truncate mt-1 ${subtitleColor}`}>
              {subtitle}
            </span>
          )}
        </span>
      </span>
    );
  }

  // Official Concept 2 Minimal Wordmark (no outer badge, bold modern typography, crimson OS + underline bar)
  const effectiveSize = variant === 'compact' && size === 'md' ? SIZE_STYLES.sm : s;

  return (
    <span className={`inline-flex flex-col items-start min-w-0 select-none ${className}`}>
      <span
        className={`inline-flex items-baseline font-extrabold leading-none tracking-[-0.035em] ${effectiveSize.wordmark}`}
        style={{ fontFamily: "'Barlow', sans-serif" }}
      >
        <span className={leadColor} style={theme === 'dark' ? { color: '#FFFFFF' } : undefined}>
          {DEFAULT_SAAS_BRAND.wordmarkLead}
        </span>
        <span className="relative inline-flex flex-col items-stretch">
          <span className={accentColor}>{DEFAULT_SAAS_BRAND.wordmarkAccent}</span>
          <span
            className={`w-full ${effectiveSize.barHeight} rounded-full mt-[2px] ${barBg}`}
            aria-hidden="true"
          />
        </span>
      </span>
      {subtitle && (
        <span className={`${effectiveSize.subtitle} font-medium truncate mt-1.5 leading-none ${subtitleColor}`}>
          {subtitle}
        </span>
      )}
    </span>
  );
}
