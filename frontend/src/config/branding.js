export const DEFAULT_SAAS_BRAND = {
  appName: 'GymOS',
  wordmarkLead: 'Gym',
  wordmarkAccent: 'OS',
  shortMark: 'GO',
  subtitle: 'Gym Operations SaaS',
  legalEntityName: 'GymOS',
  supportEmail: 'support@gymos.in',
  branchFallback: 'Main Branch',
  primaryColor: '#D62E1F',
  primaryDarkAccent: '#F24B3D',
  secondaryColor: '#111114',
  accentColor: '#F59E0B',
  faviconSvgPath: '/brand/gymos-favicon.svg',
  assets: {
    horizontalDark: '/brand/gymos-logo-dark.svg',
    horizontalLight: '/brand/gymos-logo-light.svg',
    compactDark: '/brand/gymos-logo-compact-dark.svg',
    compactLight: '/brand/gymos-logo-compact-light.svg',
    iconDark: '/brand/gymos-icon-dark.svg',
    iconLight: '/brand/gymos-icon-light.svg',
    favicon: '/brand/gymos-favicon.svg',
  },
  currency: 'INR',
  currencySymbol: '₹',
  dateFormat: 'DD/MM/YYYY',
  timeFormat: '12h',
  timezone: 'Asia/Kolkata',
  language: 'en',
};

/**
 * Resolves display branding & localization from the authenticated user/tenant context,
 * falling back to neutral SaaS defaults without hardcoded gym identity.
 */
export function getTenantBrand(user = null) {
  const tenantObj = user?.tenant && typeof user.tenant === 'object' ? user.tenant : null;
  const branchObj = user?.branchId && typeof user.branchId === 'object' ? user.branchId : null;
  const tenantName =
    tenantObj?.name ||
    user?.gymName ||
    branchObj?.gymName ||
    branchObj?.name ||
    DEFAULT_SAAS_BRAND.appName;
  const branchLabel = branchObj?.city || branchObj?.name || DEFAULT_SAAS_BRAND.branchFallback;

  const branding = {
    primaryColor: tenantObj?.branding?.primaryColor || DEFAULT_SAAS_BRAND.primaryColor,
    secondaryColor: tenantObj?.branding?.secondaryColor || DEFAULT_SAAS_BRAND.secondaryColor,
    accentColor: tenantObj?.branding?.accentColor || DEFAULT_SAAS_BRAND.accentColor,
  };

  const config = {
    currency: tenantObj?.config?.currency || DEFAULT_SAAS_BRAND.currency,
    currencySymbol: tenantObj?.config?.currencySymbol || DEFAULT_SAAS_BRAND.currencySymbol,
    dateFormat: tenantObj?.config?.dateFormat || DEFAULT_SAAS_BRAND.dateFormat,
    timeFormat: tenantObj?.config?.timeFormat || DEFAULT_SAAS_BRAND.timeFormat,
    timezone: tenantObj?.config?.timezone || DEFAULT_SAAS_BRAND.timezone,
    language: tenantObj?.config?.language || DEFAULT_SAAS_BRAND.language,
  };

  return {
    appName: tenantName,
    isCustomTenant: Boolean(tenantName && tenantName !== DEFAULT_SAAS_BRAND.appName),
    subtitle: branchObj?.city ? `${branchObj.city} Workspace` : DEFAULT_SAAS_BRAND.subtitle,
    branchLabel,
    logoUrl: tenantObj?.logoUrl || user?.logoUrl || branchObj?.logoUrl || null,
    faviconUrl: tenantObj?.faviconUrl || null,
    branding,
    config,
  };
}

/**
 * Applies tenant white-label CSS variables and document title/favicon safely.
 */
export function applyTenantTheme(brand) {
  if (typeof document === 'undefined' || !brand) return;
  const root = document.documentElement;
  if (brand.branding?.primaryColor) root.style.setProperty('--brand-primary', brand.branding.primaryColor);
  if (brand.branding?.secondaryColor) root.style.setProperty('--brand-secondary', brand.branding.secondaryColor);
  if (brand.branding?.accentColor) root.style.setProperty('--brand-accent', brand.branding.accentColor);
  if (brand.appName) document.title = `${brand.appName} — Workspace`;
  const targetFavicon = brand.faviconUrl || DEFAULT_SAAS_BRAND.faviconSvgPath;
  if (targetFavicon) {
    let link = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = targetFavicon;
  }
}

export function formatTenantCurrency(amount, user = null) {
  const brand = getTenantBrand(user);
  const num = Number(amount) || 0;
  try {
    return new Intl.NumberFormat(brand.config.language === 'ta' ? 'ta-IN' : 'en-IN', {
      style: 'currency',
      currency: brand.config.currency,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${brand.config.currencySymbol}${num.toFixed(2)}`;
  }
}
