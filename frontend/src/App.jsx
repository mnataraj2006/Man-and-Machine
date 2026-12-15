import React, { useState, useEffect, useCallback, Suspense, lazy as reactLazy } from 'react';
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { isChunkLoadError, reloadOnceForStaleChunk } from './utils/chunkRecovery.js';

const lazy = (importer) =>
  reactLazy(() =>
    importer().catch((error) => {
      if (isChunkLoadError(error) && reloadOnceForStaleChunk()) {
        return new Promise(() => {});
      }
      throw error;
    })
  );

const LandingPage = lazy(() => import('./pages/LandingPage.jsx'));
const LegalPage = lazy(() => import('./pages/LegalPage.jsx'));
const FeatureUpgradeGate = lazy(() => import('./components/Admin/FeatureUpgradeGate.jsx'));
const NotFound = lazy(() => import('./components/UI/NotFound.jsx'));
const Login = lazy(() => import('./pages/Login.jsx'));
const Signup = lazy(() => import('./pages/Signup.jsx'));
const RegisterMember = lazy(() => import('./pages/RegisterMember.jsx'));
const RegisterGym = lazy(() => import('./pages/RegisterGym.jsx'));
const AdminOnboarding = lazy(() => import('./pages/Admin/Onboarding.jsx'));
const AdminTenantConfiguration = lazy(() => import('./pages/Admin/TenantConfiguration.jsx'));
const ActivateAccount = lazy(() => import('./pages/ActivateAccount.jsx'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'));
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'));
import ClientLayout from './components/Client/ClientLayout.jsx';
const DashboardHome = lazy(() => import('./pages/Client/DashboardHome.jsx'));
const Workouts = lazy(() => import('./pages/Client/Workouts.jsx'));
const WorkoutDetail = lazy(() => import('./pages/Client/WorkoutDetail.jsx'));
const Attendance = lazy(() => import('./pages/Client/Attendance.jsx'));
const Progress = lazy(() => import('./pages/Client/Progress.jsx'));
const Membership = lazy(() => import('./pages/Client/Membership.jsx'));
const Payments = lazy(() => import('./pages/Client/Payments.jsx'));
const Trainer = lazy(() => import('./pages/Client/Trainer.jsx'));
const Notifications = lazy(() => import('./pages/Client/Notifications.jsx'));
const Profile = lazy(() => import('./pages/Client/Profile.jsx'));
const Settings = lazy(() => import('./pages/Client/Settings.jsx'));
const ClientBiometricAccess = lazy(() => import('./pages/Client/BiometricAccess.jsx'));

// Admin Application Suite
import AdminLayout from './components/Admin/AdminLayout.jsx';
const AdminDashboardHome = lazy(() => import('./pages/Admin/DashboardHome.jsx'));
const AdminBranches = lazy(() => import('./pages/Admin/Branches.jsx'));
const AdminClients = lazy(() => import('./pages/Admin/Clients.jsx'));
const AdminMemberProfile = lazy(() => import('./pages/Admin/MemberProfile360.jsx'));
const AdminTrainers = lazy(() => import('./pages/Admin/Trainers.jsx'));
const AdminMembershipPlans = lazy(() => import('./pages/Admin/MembershipPlans.jsx'));
const AdminMemberships = lazy(() => import('./pages/Admin/Memberships.jsx'));
const AdminAttendance = lazy(() => import('./pages/Admin/Attendance.jsx'));
const AdminPayments = lazy(() => import('./pages/Admin/Payments.jsx'));
const AdminNotifications = lazy(() => import('./pages/Admin/Notifications.jsx'));
const AdminSettings = lazy(() => import('./pages/Admin/Settings.jsx'));
const AdminSubscriptionBilling = lazy(() => import('./pages/Admin/SubscriptionBilling.jsx'));
const AdminSupportTickets = lazy(() => import('./pages/Admin/SupportTickets.jsx'));
const PlatformControlCenter = lazy(() => import('./pages/Platform/PlatformControlCenter.jsx'));
const AdminValueConfiguration = lazy(() => import('./pages/Admin/ValueConfiguration.jsx'));
const WhatsAppSettings = lazy(() => import('./pages/Admin/WhatsApp.jsx'));
const AdminSmsSettings = lazy(() => import('./pages/Admin/SmsSettings.jsx'));
const AdminFinanceSummary = lazy(() => import('./pages/Admin/Finance/FinanceSummary.jsx'));
const AdminCashApprovals = lazy(() => import('./pages/Admin/Finance/CashApprovals.jsx'));
const AdminAllInvoices = lazy(() => import('./pages/Admin/Finance/AllInvoices.jsx'));
const AdminTodayInvoices = lazy(() => import('./pages/Admin/Finance/TodayInvoices.jsx'));
const AdminDailyCollections = lazy(() => import('./pages/Admin/Finance/DailyCollections.jsx'));
const AdminMonthlyCollections = lazy(() => import('./pages/Admin/Finance/MonthlyCollections.jsx'));
const AdminExpenses = lazy(() => import('./pages/Admin/Finance/Expenses.jsx'));
const AdminFinanceConfig = lazy(() => import('./pages/Admin/Finance/FinanceConfigPage.jsx'));
const AdminReports = lazy(() => import('./pages/Admin/Reports.jsx'));
const AdminBiometricDevices = lazy(() => import('./pages/Admin/BiometricDevices.jsx'));
const AdminEmployees = lazy(() => import('./pages/Admin/Employees.jsx'));
const AdminEmployeeProfile = lazy(() => import('./pages/Admin/EmployeeProfile.jsx'));
const AdminMigrationCenter = lazy(() => import('./pages/Admin/MigrationCenter.jsx'));

// Trainer Application Suite
import TrainerLayout from './components/Trainer/TrainerLayout.jsx';
const TrainerDashboardHome = lazy(() => import('./pages/Trainer/DashboardHome.jsx'));
const TrainerClients = lazy(() => import('./pages/Trainer/Clients.jsx'));
const TrainerClientDetail = lazy(() => import('./pages/Trainer/ClientDetail.jsx'));
const TrainerWorkouts = lazy(() => import('./pages/Trainer/Workouts.jsx'));
const TrainerWorkoutCreate = lazy(() => import('./pages/Trainer/WorkoutCreate.jsx'));
const TrainerSchedule = lazy(() => import('./pages/Trainer/Schedule.jsx'));
const TrainerSessions = lazy(() => import('./pages/Trainer/Sessions.jsx'));
const TrainerProgress = lazy(() => import('./pages/Trainer/Progress.jsx'));
const TrainerAttendance = lazy(() => import('./pages/Trainer/Attendance.jsx'));
const TrainerNotifications = lazy(() => import('./pages/Trainer/Notifications.jsx'));
const TrainerProfile = lazy(() => import('./pages/Trainer/Profile.jsx'));
const TrainerSettings = lazy(() => import('./pages/Trainer/Settings.jsx'));
import authService from './services/auth.js';
import { useTheme } from './context/ThemeContext.jsx';
import { DEFAULT_SAAS_BRAND } from './config/branding.js';
import { BrandedLoader, PageSkeleton } from './components/UI/LoadingSystem.jsx';
import MaintenanceScreen from './components/UI/MaintenanceScreen.jsx';
import { fetchMaintenanceStatus } from './utils/maintenanceClient.js';

const RouteFallback = () => <BrandedLoader message="Preparing your workspace" />;

const PortalContentFallback = () => (
  <div className="py-1">
    <PageSkeleton />
  </div>
);

class RouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unable to render this page.' };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 space-y-3 text-red-900">
          <p className="text-sm font-semibold">Failed to load page content</p>
          <p className="text-xs text-red-800">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-3.5 py-1.5 rounded-md bg-white border border-red-200 text-xs font-semibold text-red-900 cursor-pointer"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function FeatureGate({ featureCode, featureLabel, portalType = 'admin', dashboardPath = '/admin/dashboard', onNavigate, children }) {
  const user = authService.getUser();
  const ent = user?.entitlements || null;
  if (
    ent &&
    !ent.isLegacyUnassigned &&
    (!Array.isArray(ent.features) || !ent.features.includes(featureCode))
  ) {
    return (
      <FeatureUpgradeGate
        featureCode={featureCode}
        featureLabel={featureLabel}
        entitlements={ent}
        onNavigate={onNavigate}
        portalType={portalType}
        dashboardPath={dashboardPath}
      />
    );
  }
  return children;
}

const buildLoginRedirect = (location) => {
  const full = `${location.pathname || ''}${location.search || ''}`;
  if (!full || full === '/' || full.startsWith('/login')) return '/login';
  return `/login?redirect=${encodeURIComponent(full)}`;
};

function AdminPortalShell({ onNavigate, onLogout }) {
  const location = useLocation();
  const isAuthed = authService.isAuthenticated();
  const user = authService.getUser();
  if (!isAuthed) return <Navigate to={buildLoginRedirect(location)} replace />;
  if (!authService.isTenantAdminRole(user)) return <Navigate to={authService.getDashboardRoute(user)} replace />;

  return (
    <AdminLayout currentPath={location.pathname} onNavigate={onNavigate} onLogout={onLogout}>
      <RouteErrorBoundary resetKey={location.pathname}>
        <Suspense key={location.pathname} fallback={<PortalContentFallback />}>
          <Outlet />
        </Suspense>
      </RouteErrorBoundary>
    </AdminLayout>
  );
}

function ClientPortalShell({ onNavigate, onLogout }) {
  const location = useLocation();
  const isAuthed = authService.isAuthenticated();
  const user = authService.getUser();
  if (!isAuthed) return <Navigate to={buildLoginRedirect(location)} replace />;
  const role = user?.role;
  const isEmployeePortalOnly =
    role === 'EMPLOYEE' &&
    !authService.isTenantAdminRole(user) &&
    (location.pathname === '/client' || location.pathname === '/client/dashboard' || location.pathname === '/client/settings');
  if (role !== 'CLIENT' && !isEmployeePortalOnly) {
    return <Navigate to={authService.getDashboardRoute(user)} replace />;
  }

  return (
    <ClientLayout currentPath={location.pathname} onNavigate={onNavigate} onLogout={onLogout}>
      <Suspense key={location.pathname} fallback={<PortalContentFallback />}>
        <Outlet />
      </Suspense>
    </ClientLayout>
  );
}

function TrainerPortalShell({ onNavigate, onLogout }) {
  const location = useLocation();
  const isAuthed = authService.isAuthenticated();
  const user = authService.getUser();
  if (!isAuthed) return <Navigate to={buildLoginRedirect(location)} replace />;
  if (user?.role !== 'TRAINER' && !authService.isTenantAdminRole(user)) {
    return <Navigate to={authService.getDashboardRoute(user)} replace />;
  }

  return (
    <TrainerLayout currentPath={location.pathname} onNavigate={onNavigate} onLogout={onLogout}>
      <Suspense key={location.pathname} fallback={<PortalContentFallback />}>
        <Outlet />
      </Suspense>
    </TrainerLayout>
  );
}

function PlatformPortalShell({ onNavigate }) {
  const location = useLocation();
  const isAuthed = authService.isAuthenticated();
  const user = authService.getUser();
  if (!isAuthed) return <Navigate to={buildLoginRedirect(location)} replace />;
  if (!authService.isPlatformRole(user)) return <Navigate to={authService.getDashboardRoute(user)} replace />;

  return (
    <Suspense fallback={<RouteFallback />}>
      <PlatformControlCenter currentPath={location.pathname} onNavigate={onNavigate} />
    </Suspense>
  );
}

function AccountRedirect() {
  if (!authService.isAuthenticated()) return <Navigate to="/login" replace />;
  return <Navigate to={authService.getDashboardRoute(authService.getUser())} replace />;
}

function MembershipRedirect() {
  if (!authService.isAuthenticated()) return <Navigate to="/login" replace />;
  const user = authService.getUser();
  return <Navigate to={user?.role === 'CLIENT' ? '/client/membership' : authService.getDashboardRoute(user)} replace />;
}

function PlatformLoginRedirect() {
  const user = authService.getUser();
  if (authService.isAuthenticated() && authService.isPlatformRole(user)) {
    return <Navigate to="/platform/dashboard" replace />;
  }
  return <Navigate to="/login" replace />;
}

function LegacyValueConfigRedirect() {
  if (!authService.isAuthenticated()) return <Navigate to="/login" replace />;
  const user = authService.getUser();
  if (!authService.isTenantAdminRole(user)) return <Navigate to={authService.getDashboardRoute(user)} replace />;
  return <Navigate to="/admin/settings/value-configuration" replace />;
}

function LegacyPlatformBillingRedirect() {
  if (!authService.isAuthenticated()) return <Navigate to="/login" replace />;
  const user = authService.getUser();
  return <Navigate to={authService.isPlatformRole(user) ? '/platform/plans' : authService.getDashboardRoute(user)} replace />;
}

function AdminEmployeeProfileRoute({ onNavigate }) {
  const { empId } = useParams();
  return <AdminEmployeeProfile employeeId={empId} onNavigate={onNavigate} />;
}

function AdminReportsCategoryRoute({ onNavigate }) {
  const { category } = useParams();
  return <AdminReports initialCategory={category || null} onNavigate={onNavigate} />;
}

function ClientWorkoutDetailRoute({ onNavigate }) {
  const { workoutId } = useParams();
  return <WorkoutDetail workoutId={workoutId} onNavigate={onNavigate} />;
}

function ClientTrainerDetailRoute({ onNavigate }) {
  const { trainerId } = useParams();
  return <Trainer selectedTrainerId={trainerId} onNavigate={onNavigate} />;
}

function TrainerClientDetailRoute({ onNavigate }) {
  const { clientId } = useParams();
  return <TrainerClientDetail clientId={clientId} onNavigate={onNavigate} />;
}

function TrainerWorkoutCreateRoute({ onNavigate }) {
  const { workoutId } = useParams();
  return <TrainerWorkoutCreate workoutId={workoutId || 'create'} onNavigate={onNavigate} />;
}

function ActivateAccountRoute({ onNavigate }) {
  const { token } = useParams();
  return <ActivateAccount token={token} onNavigate={onNavigate} />;
}

function ResetPasswordRoute({ onNavigate }) {
  const { token } = useParams();
  return <ResetPassword token={token} onNavigate={onNavigate} />;
}

const RESERVED_ROUTE_SLUGS = new Set([
  'admin',
  'client',
  'trainer',
  'platform',
  'login',
  'signup',
  'register',
  'register-gym',
  'register-member',
  'forgot-password',
  'reset-password',
  'activate-account',
  'terms',
  'privacy',
  'pricing',
  'account',
  'membership',
  'plan',
  'business',
  'owner',
  'review',
  'payment',
  'success',
  'settings',
  'api',
]);

function PreserveSearchRedirect({ to }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search || ''}`} replace />;
}

function TenantLoginRoute({ onNavigate }) {
  const { tenantSlug } = useParams();
  if (!tenantSlug || RESERVED_ROUTE_SLUGS.has(tenantSlug.toLowerCase())) {
    return <NotFoundRoute onNavigate={onNavigate} />;
  }
  return <Login onNavigate={onNavigate} />;
}

function TenantRegisterMemberRoute({ onNavigate }) {
  const { tenantSlug } = useParams();
  if (!tenantSlug || RESERVED_ROUTE_SLUGS.has(tenantSlug.toLowerCase())) {
    return <NotFoundRoute onNavigate={onNavigate} />;
  }
  return <RegisterMember onNavigate={onNavigate} />;
}

function LegacyTenantRegisterRedirect({ onNavigate }) {
  const { tenantSlug } = useParams();
  const location = useLocation();
  if (!tenantSlug || RESERVED_ROUTE_SLUGS.has(tenantSlug.toLowerCase())) {
    return <NotFoundRoute onNavigate={onNavigate} />;
  }
  return <Navigate to={`/register-member/${tenantSlug.toLowerCase()}${location.search || ''}`} replace />;
}

function PublicLight({ children }) {
  return (
    <div className="mm-dashboard-theme min-h-screen">
      <Suspense fallback={<RouteFallback />}>{children}</Suspense>
    </div>
  );
}

function NotFoundRoute({ compact = false, onNavigate }) {
  const location = useLocation();
  return <NotFound compact={compact} path={location.pathname} onNavigate={onNavigate} />;
}

export default function App() {
  const location = useLocation();
  const rrNavigate = useNavigate();
  const { setRoutePath } = useTheme();
  const [, setAuthTick] = useState(0);
  const [maintenanceState, setMaintenanceState] = useState(null);

  const navigate = useCallback(
    (rawPath) => {
      if (!rawPath) return;
      rrNavigate(rawPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [rrNavigate]
  );

  const handleLogout = useCallback(async () => {
    await authService.logout();
    rrNavigate('/login', { replace: true });
  }, [rrNavigate]);

  useEffect(() => {
    const onAuthChange = () => setAuthTick((t) => t + 1);
    const onMaintenance = (ev) => {
      if (ev?.detail?.active) {
        setMaintenanceState(ev.detail);
      }
    };
    window.addEventListener('storage', onAuthChange);
    window.addEventListener('mm-auth-changed', onAuthChange);
    window.addEventListener('mm-maintenance-mode', onMaintenance);
    return () => {
      window.removeEventListener('storage', onAuthChange);
      window.removeEventListener('mm-auth-changed', onAuthChange);
      window.removeEventListener('mm-maintenance-mode', onMaintenance);
    };
  }, []);

  const refreshMaintenanceStatus = useCallback(async () => {
    const status = await fetchMaintenanceStatus();
    if (status?.active) {
      setMaintenanceState(status);
    } else {
      setMaintenanceState(null);
    }
    return status;
  }, []);

  useEffect(() => {
    const p = location.pathname || '';
    const isGatedRoute =
      p.startsWith('/admin') ||
      p.startsWith('/client') ||
      p.startsWith('/trainer') ||
      p.startsWith('/register-gym') ||
      p.startsWith('/register-member') ||
      p.startsWith('/signup');
    if (isGatedRoute && !authService.isPlatformRole(authService.getUser())) {
      refreshMaintenanceStatus();
    }
  }, [location.pathname, refreshMaintenanceStatus]);

  useEffect(() => {
    const pathname = location.pathname;
    setRoutePath(pathname);
    const isPortalRoute =
      pathname.startsWith('/admin') ||
      pathname.startsWith('/client') ||
      pathname.startsWith('/trainer') ||
      pathname.startsWith('/platform') ||
      pathname === '/account';
    if (!isPortalRoute && typeof document !== 'undefined') {
      document.title = `${DEFAULT_SAAS_BRAND.appName} | ${DEFAULT_SAAS_BRAND.subtitle}`;
      const iconLink = document.querySelector("link[rel~='icon']");
      if (iconLink) {
        iconLink.href = DEFAULT_SAAS_BRAND.faviconSvgPath;
      }
    }
  }, [location.pathname, setRoutePath]);

  // Normalize trailing slashes cleanly
  if (location.pathname.length > 1 && location.pathname.endsWith('/')) {
    const clean = location.pathname.replace(/\/+$/, '') || '/';
    return <Navigate to={`${clean}${location.search || ''}`} replace />;
  }

  const isMaintenanceBlockedRoute =
    (location.pathname.startsWith('/admin') ||
      location.pathname.startsWith('/client') ||
      location.pathname.startsWith('/trainer') ||
      location.pathname.startsWith('/register-gym') ||
      location.pathname.startsWith('/register-member') ||
      location.pathname.startsWith('/signup')) &&
    !authService.isPlatformRole(authService.getUser());

  if (maintenanceState?.active && isMaintenanceBlockedRoute) {
    return <MaintenanceScreen maintenance={maintenanceState} onRetry={refreshMaintenanceStatus} />;
  }

  return (
    <Routes>
      {/* Public & Auth Routes */}
      <Route path="/" element={<PublicLight><LandingPage onNavigate={navigate} /></PublicLight>} />
      <Route path="/pricing" element={<PublicLight><LandingPage onNavigate={navigate} /></PublicLight>} />
      <Route path="/terms" element={<PublicLight><LegalPage type="terms" onNavigate={navigate} /></PublicLight>} />
      <Route path="/privacy" element={<PublicLight><LegalPage type="privacy" onNavigate={navigate} /></PublicLight>} />

      {/* Canonical Gym Owner Registration Routes */}
      <Route path="/register-gym" element={<PublicLight><RegisterGym currentPath={location.pathname} onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-gym/plan" element={<PublicLight><RegisterGym currentPath={location.pathname} onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-gym/business" element={<PublicLight><RegisterGym currentPath={location.pathname} onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-gym/owner" element={<PublicLight><RegisterGym currentPath={location.pathname} onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-gym/review" element={<PublicLight><RegisterGym currentPath={location.pathname} onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-gym/success" element={<PublicLight><RegisterGym currentPath={location.pathname} onNavigate={navigate} /></PublicLight>} />

      {/* Legacy Gym Registration Redirects */}
      <Route path="/register" element={<PreserveSearchRedirect to="/register-gym" />} />
      <Route path="/register/plan" element={<PreserveSearchRedirect to="/register-gym/plan" />} />
      <Route path="/register/business" element={<PreserveSearchRedirect to="/register-gym/business" />} />
      <Route path="/register/owner" element={<PreserveSearchRedirect to="/register-gym/owner" />} />
      <Route path="/register/review" element={<PreserveSearchRedirect to="/register-gym/review" />} />
      <Route path="/register/payment" element={<PreserveSearchRedirect to="/register-gym/review" />} />
      <Route path="/register/success" element={<PreserveSearchRedirect to="/register-gym/success" />} />

      {/* Canonical Auth & Member Registration Routes */}
      <Route path="/login" element={<PublicLight><Login onNavigate={navigate} /></PublicLight>} />
      <Route path="/login/:tenantSlug" element={<PublicLight><TenantLoginRoute onNavigate={navigate} /></PublicLight>} />
      <Route path="/platform/login" element={<PlatformLoginRedirect />} />
      <Route path="/signup" element={<PublicLight><Signup onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-member" element={<PublicLight><RegisterMember onNavigate={navigate} /></PublicLight>} />
      <Route path="/register-member/:tenantSlug" element={<PublicLight><TenantRegisterMemberRoute onNavigate={navigate} /></PublicLight>} />
      <Route path="/signup/:tenantSlug" element={<PublicLight><LegacyTenantRegisterRedirect onNavigate={navigate} /></PublicLight>} />
      <Route path="/register/:tenantSlug" element={<PublicLight><LegacyTenantRegisterRedirect onNavigate={navigate} /></PublicLight>} />
      <Route path="/activate-account/:token" element={<PublicLight><ActivateAccountRoute onNavigate={navigate} /></PublicLight>} />
      <Route path="/forgot-password" element={<PublicLight><ForgotPassword onNavigate={navigate} /></PublicLight>} />
      <Route path="/reset-password/:token" element={<PublicLight><ResetPasswordRoute onNavigate={navigate} /></PublicLight>} />

      {/* Legacy Redirects */}
      <Route path="/account" element={<AccountRedirect />} />
      <Route path="/membership" element={<MembershipRedirect />} />
      <Route path="/settings/value-configuration" element={<LegacyValueConfigRedirect />} />
      <Route path="/admin/platform-billing" element={<LegacyPlatformBillingRedirect />} />

      {/* Platform Super Admin Portal */}
      <Route path="/platform/*" element={<PlatformPortalShell onNavigate={navigate} />} />

      {/* Admin Portal */}
      <Route path="/admin" element={<AdminPortalShell onNavigate={navigate} onLogout={handleLogout} />}>
        <Route index element={<AdminDashboardHome onNavigate={navigate} />} />
        <Route path="dashboard" element={<AdminDashboardHome onNavigate={navigate} />} />
        <Route path="onboarding" element={<AdminOnboarding onNavigate={navigate} />} />
        <Route path="settings/tenant" element={<Navigate to="/admin/settings?section=gym-profile" replace />} />
        <Route path="settings/billing" element={<AdminSubscriptionBilling onNavigate={navigate} />} />
        <Route path="support" element={<AdminSupportTickets onNavigate={navigate} />} />
        <Route path="branches" element={<AdminBranches onNavigate={navigate} />} />
        <Route path="members/:memberId" element={<AdminMemberProfile onNavigate={navigate} />} />
        <Route path="clients/:memberId" element={<AdminMemberProfile onNavigate={navigate} />} />
        <Route path="clients/*" element={<AdminClients onNavigate={navigate} />} />
        <Route path="trainers/*" element={<FeatureGate featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Management" onNavigate={navigate}><AdminTrainers onNavigate={navigate} /></FeatureGate>} />
        <Route path="employees" element={<FeatureGate featureCode="EMPLOYEE_MANAGEMENT" featureLabel="Employee Management" onNavigate={navigate}><AdminEmployees onNavigate={navigate} /></FeatureGate>} />
        <Route path="employees/:empId" element={<FeatureGate featureCode="EMPLOYEE_MANAGEMENT" featureLabel="Employee Management" onNavigate={navigate}><AdminEmployeeProfileRoute onNavigate={navigate} /></FeatureGate>} />
        <Route path="membership-plans/*" element={<AdminMembershipPlans onNavigate={navigate} />} />
        <Route path="memberships" element={<AdminMemberships onNavigate={navigate} />} />
        <Route path="attendance" element={<AdminAttendance onNavigate={navigate} />} />
        <Route path="biometric/*" element={<FeatureGate featureCode="BIOMETRIC_INTEGRATION" featureLabel="Biometric Devices & Access" onNavigate={navigate}><AdminBiometricDevices onNavigate={navigate} /></FeatureGate>} />
        <Route path="biometric-devices/*" element={<PreserveSearchRedirect to="/admin/biometric" />} />
        <Route path="migration" element={<AdminMigrationCenter />} />
        <Route path="payments" element={<AdminPayments onNavigate={navigate} />} />
        <Route path="finance" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminFinanceSummary onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/summary" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminFinanceSummary onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/cash-approvals" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminCashApprovals onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/invoices/today" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminTodayInvoices onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/invoices" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminAllInvoices onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/collections/daily" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminDailyCollections onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/collections/monthly" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminMonthlyCollections onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/expenses" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminExpenses onNavigate={navigate} /></FeatureGate>} />
        <Route path="finance/config" element={<FeatureGate featureCode="FINANCIAL_ANALYTICS" featureLabel="Finance & Invoices" onNavigate={navigate}><AdminFinanceConfig onNavigate={navigate} /></FeatureGate>} />
        <Route path="reports" element={<FeatureGate featureCode="ADVANCED_REPORTS" featureLabel="Advanced Reports" onNavigate={navigate}><AdminReports initialCategory={null} onNavigate={navigate} /></FeatureGate>} />
        <Route path="reports/:category" element={<FeatureGate featureCode="ADVANCED_REPORTS" featureLabel="Advanced Reports" onNavigate={navigate}><AdminReportsCategoryRoute onNavigate={navigate} /></FeatureGate>} />
        <Route path="notifications" element={<AdminNotifications onNavigate={navigate} />} />
        <Route path="settings" element={<AdminSettings onNavigate={navigate} onLogout={handleLogout} />} />
        <Route path="settings/value-configuration" element={<AdminValueConfiguration onNavigate={navigate} />} />
        <Route path="settings/sms" element={<AdminSmsSettings onNavigate={navigate} />} />
        <Route path="settings/communications" element={<AdminSmsSettings onNavigate={navigate} />} />
        <Route path="settings/whatsapp" element={<FeatureGate featureCode="WHATSAPP_NOTIFICATIONS" featureLabel="WhatsApp Business" onNavigate={navigate}><WhatsAppSettings initialTab="connection" /></FeatureGate>} />
        <Route path="settings/whatsapp/templates" element={<FeatureGate featureCode="WHATSAPP_NOTIFICATIONS" featureLabel="WhatsApp Business" onNavigate={navigate}><WhatsAppSettings initialTab="templates" /></FeatureGate>} />
        <Route path="settings/whatsapp/automation" element={<FeatureGate featureCode="WHATSAPP_NOTIFICATIONS" featureLabel="WhatsApp Business" onNavigate={navigate}><WhatsAppSettings initialTab="automation" /></FeatureGate>} />
        <Route path="settings/whatsapp/logs" element={<FeatureGate featureCode="WHATSAPP_NOTIFICATIONS" featureLabel="WhatsApp Business" onNavigate={navigate}><WhatsAppSettings initialTab="logs" /></FeatureGate>} />
        <Route path="whatsapp/logs" element={<FeatureGate featureCode="WHATSAPP_NOTIFICATIONS" featureLabel="WhatsApp Business" onNavigate={navigate}><WhatsAppSettings initialTab="logs" /></FeatureGate>} />
        <Route path="*" element={<NotFoundRoute compact onNavigate={navigate} />} />
      </Route>

      {/* Client Portal */}
      <Route path="/client" element={<ClientPortalShell onNavigate={navigate} onLogout={handleLogout} />}>
        <Route index element={<DashboardHome onNavigate={navigate} />} />
        <Route path="dashboard" element={<DashboardHome onNavigate={navigate} />} />
        <Route path="workouts" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="WORKOUT_MANAGEMENT" featureLabel="Workout Plans & Sessions" onNavigate={navigate}><Workouts onNavigate={navigate} /></FeatureGate>} />
        <Route path="workouts/:workoutId" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="WORKOUT_MANAGEMENT" featureLabel="Workout Plans & Sessions" onNavigate={navigate}><ClientWorkoutDetailRoute onNavigate={navigate} /></FeatureGate>} />
        <Route path="attendance" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="ATTENDANCE_TRACKING" featureLabel="Attendance Tracking" onNavigate={navigate}><Attendance onNavigate={navigate} /></FeatureGate>} />
        <Route path="biometric" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="BIOMETRIC_INTEGRATION" featureLabel="Biometric Access" onNavigate={navigate}><ClientBiometricAccess onNavigate={navigate} /></FeatureGate>} />
        <Route path="progress" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="FITNESS_PROGRESS" featureLabel="Fitness Progress Tracking" onNavigate={navigate}><Progress onNavigate={navigate} /></FeatureGate>} />
        <Route path="membership" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="MEMBERSHIP_MANAGEMENT" featureLabel="Membership Plans" onNavigate={navigate}><Membership onNavigate={navigate} /></FeatureGate>} />
        <Route path="membership/plans" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="MEMBERSHIP_MANAGEMENT" featureLabel="Membership Plans" onNavigate={navigate}><Membership onNavigate={navigate} /></FeatureGate>} />
        <Route path="payments" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="FINANCIAL_ANALYTICS" featureLabel="Payments & Invoices" onNavigate={navigate}><Payments onNavigate={navigate} /></FeatureGate>} />
        <Route path="my-trainer" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Personal Trainer & Bookings" onNavigate={navigate}><Trainer onNavigate={navigate} /></FeatureGate>} />
        <Route path="trainer" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Personal Trainer & Bookings" onNavigate={navigate}><Trainer onNavigate={navigate} /></FeatureGate>} />
        <Route path="my-trainer/:trainerId" element={<FeatureGate portalType="client" dashboardPath="/client/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Personal Trainer & Bookings" onNavigate={navigate}><ClientTrainerDetailRoute onNavigate={navigate} /></FeatureGate>} />
        <Route path="notifications" element={<Notifications onNavigate={navigate} />} />
        <Route path="profile" element={<Profile onNavigate={navigate} />} />
        <Route path="settings" element={<Settings onNavigate={navigate} onLogout={handleLogout} />} />
        <Route path="*" element={<NotFoundRoute compact onNavigate={navigate} />} />
      </Route>

      {/* Trainer Portal */}
      <Route path="/trainer" element={<TrainerPortalShell onNavigate={navigate} onLogout={handleLogout} />}>
        <Route index element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Portal" onNavigate={navigate}><TrainerDashboardHome onNavigate={navigate} /></FeatureGate>} />
        <Route path="dashboard" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Portal" onNavigate={navigate}><TrainerDashboardHome onNavigate={navigate} /></FeatureGate>} />
        <Route path="clients" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Clients" onNavigate={navigate}><TrainerClients onNavigate={navigate} /></FeatureGate>} />
        <Route path="clients/:clientId" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Client Dossier" onNavigate={navigate}><TrainerClientDetailRoute onNavigate={navigate} /></FeatureGate>} />
        <Route path="workouts/create" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="WORKOUT_MANAGEMENT" featureLabel="Workout Plans" onNavigate={navigate}><TrainerWorkoutCreate workoutId="create" onNavigate={navigate} /></FeatureGate>} />
        <Route path="workouts/:workoutId" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="WORKOUT_MANAGEMENT" featureLabel="Workout Plans" onNavigate={navigate}><TrainerWorkoutCreateRoute onNavigate={navigate} /></FeatureGate>} />
        <Route path="workouts" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="WORKOUT_MANAGEMENT" featureLabel="Workout Plans" onNavigate={navigate}><TrainerWorkouts onNavigate={navigate} /></FeatureGate>} />
        <Route path="schedule" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Schedule" onNavigate={navigate}><TrainerSchedule onNavigate={navigate} /></FeatureGate>} />
        <Route path="sessions" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="TRAINER_MANAGEMENT" featureLabel="Trainer Sessions" onNavigate={navigate}><TrainerSessions onNavigate={navigate} /></FeatureGate>} />
        <Route path="progress" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="FITNESS_PROGRESS" featureLabel="Fitness Progress Tracking" onNavigate={navigate}><TrainerProgress onNavigate={navigate} /></FeatureGate>} />
        <Route path="attendance" element={<FeatureGate portalType="trainer" dashboardPath="/trainer/dashboard" featureCode="ATTENDANCE_TRACKING" featureLabel="Attendance Tracking" onNavigate={navigate}><TrainerAttendance onNavigate={navigate} /></FeatureGate>} />
        <Route path="notifications" element={<TrainerNotifications onNavigate={navigate} />} />
        <Route path="profile" element={<TrainerProfile onNavigate={navigate} />} />
        <Route path="settings" element={<TrainerSettings onNavigate={navigate} onLogout={handleLogout} />} />
        <Route path="*" element={<NotFoundRoute compact onNavigate={navigate} />} />
      </Route>

      {/* Top-level 404 */}
      <Route path="*" element={<PublicLight><NotFoundRoute onNavigate={navigate} /></PublicLight>} />
    </Routes>
  );
}
