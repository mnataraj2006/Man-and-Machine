import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { ADMIN_ROUTES, buildAdminUrl } from '../src/config/adminRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../src');

function read(rel) {
  return fs.readFileSync(path.join(srcRoot, rel), 'utf8');
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(js|jsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const appSrc = read('App.jsx');

// 1. Extract registered /admin child routes from App.jsx
const adminBlockMatch = appSrc.match(/<Route path="\/admin"[\s\S]*?<\/Route>\s*\n\s*\{\/\* Client Portal \*\//);
assert(adminBlockMatch, 'Could not locate Admin Portal route block in App.jsx');
const adminBlock = adminBlockMatch[0];
const registeredPaths = new Set(['/admin']);
for (const m of adminBlock.matchAll(/<Route\s+path="([^"]+)"/g)) {
  const raw = m[1].replace(/\/\*$/, '');
  registeredPaths.add(`/admin/${raw}`);
}
if (adminBlock.includes('<Route index ')) registeredPaths.add('/admin');

function isRegisteredAdminPath(targetUrl) {
  const pathname = targetUrl.split('?')[0];
  if (registeredPaths.has(pathname)) return true;
  // Check wildcard routes like /admin/clients/*, /admin/trainers/*, /admin/biometric/*, /admin/membership-plans/*, /admin/reports/:category, /admin/employees/:empId
  const wildcardPrefixes = ['/admin/clients/', '/admin/trainers/', '/admin/biometric/', '/admin/membership-plans/', '/admin/reports/', '/admin/employees/'];
  return wildcardPrefixes.some((p) => pathname.startsWith(p));
}

// 2. Verify all ADMIN_ROUTES resolve to registered App.jsx routes
for (const [key, routePath] of Object.entries(ADMIN_ROUTES)) {
  assert(isRegisteredAdminPath(routePath), `ADMIN_ROUTES.${key} (${routePath}) is not registered in App.jsx`);
}

// 3. Verify zero broken /admin/biometric-devices navigation links remain (excluding App.jsx redirect & CSV filename)
for (const file of walk(srcRoot)) {
  const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
  if (rel === 'App.jsx') continue;
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes('/admin/biometric-devices')) {
    throw new Error(`Broken route /admin/biometric-devices still referenced in ${rel}`);
  }
}

// 4. Verify all literal /admin/... navigation targets in key files are registered
const filesToScan = [
  'pages/Admin/DashboardHome.jsx',
  'pages/Admin/SubscriptionBilling.jsx',
  'components/Admin/AdminLayout.jsx',
  'pages/Admin/Attendance.jsx',
  'pages/Admin/MigrationCenter.jsx',
  'config/dashboardWidgetRegistry.js',
];

for (const rel of filesToScan) {
  const src = read(rel);
  for (const m of src.matchAll(/['"`](\/admin\/[a-zA-Z0-9/_-]+(?:\?[^'"`]*)?)['"`]/g)) {
    const url = m[1];
    assert(isRegisteredAdminPath(url), `Unregistered admin route "${url}" found in ${rel}`);
  }
}

// 5. Verify deep-link query param consumers exist in destination pages
const biometricSrc = read('pages/Admin/BiometricDevices.jsx');
assert(biometricSrc.includes("rawTab === 'bridge'") && biometricSrc.includes("rawTab === 'sync'"), 'BiometricDevices.jsx must handle bridge & sync tab aliases');
assert(biometricSrc.includes('deviceStatusFilter'), 'BiometricDevices.jsx must filter by ?status=');

const membershipsSrc = read('pages/Admin/Memberships.jsx');
assert(membershipsSrc.includes('useSearchParams') && membershipsSrc.includes('VALID_URL_STATUSES'), 'Memberships.jsx must consume ?status= via useSearchParams');

const clientsSrc = read('pages/Admin/Clients.jsx');
assert(clientsSrc.includes('useSearchParams') && clientsSrc.includes("searchParams.get('membershipStatus')"), 'Clients.jsx must consume ?membershipStatus= via useSearchParams');

const attendanceSrc = read('pages/Admin/Attendance.jsx');
assert(attendanceSrc.includes('useSearchParams') && attendanceSrc.includes("searchParams.get('datePreset')") && attendanceSrc.includes("searchParams.get('eventType')"), 'Attendance.jsx must consume ?datePreset= and ?eventType= via useSearchParams');

const employeesSrc = read('pages/Admin/Employees.jsx');
assert(employeesSrc.includes('useSearchParams') && employeesSrc.includes("searchParams.get('status')"), 'Employees.jsx must consume ?status= via useSearchParams');

assert(appSrc.includes('RouteErrorBoundary') && appSrc.includes('biometric-devices/*'), 'App.jsx must include RouteErrorBoundary and biometric-devices redirect');

// 6. Verify buildAdminUrl helper
assert.strictEqual(buildAdminUrl(ADMIN_ROUTES.CLIENTS, { membershipStatus: 'ACTIVE', search: '' }), '/admin/clients?membershipStatus=ACTIVE');
assert.strictEqual(buildAdminUrl(ADMIN_ROUTES.BIOMETRIC, { tab: 'devices', status: 'OFFLINE' }), '/admin/biometric?tab=devices&status=OFFLINE');

console.log('PASS: All Admin portal routes, deep-link parameters, redirects, and error boundary contracts verified.');
