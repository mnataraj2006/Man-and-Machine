import React, { useState, useEffect, Suspense, lazy, startTransition } from 'react';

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

// Admin Application Suite (shell static to eliminate layout flashes; pages lazy-loaded inside main)
import AdminLayout from './components/Admin/AdminLayout.jsx';
const AdminDashboardHome = lazy(() => import('./pages/Admin/DashboardHome.jsx'));
const AdminBranches = lazy(() => import('./pages/Admin/Branches.jsx'));
const AdminClients = lazy(() => import('./pages/Admin/Clients.jsx'));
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
const AdminWebsiteGallery = lazy(() => import('./pages/Admin/Website/GalleryManager.jsx'));
const AdminWebsiteContent = lazy(() => import('./pages/Admin/Website/ContentManager.jsx'));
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

// Trainer Application Suite (shell static to eliminate layout flashes; pages lazy-loaded inside main)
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

const RouteFallback = () => (
  <div className="min-h-screen bg-[#09090B] p-6 flex flex-col gap-4 animate-pulse">
    <div className="h-9 w-52 bg-[#16161A] rounded-lg" />
    <div className="h-24 bg-[#16161A] rounded-xl" />
    <div className="h-64 bg-[#16161A] rounded-xl" />
  </div>
);

const PortalContentFallback = () => (
  <div className="space-y-4 animate-pulse py-2" aria-busy="true" aria-label="Loading view">
    <div className="h-8 w-56 rounded-lg bg-[#16161A] border border-[#202027]" />
    <div className="h-28 rounded-xl bg-[#16161A] border border-[#202027]" />
    <div className="h-56 rounded-xl bg-[#16161A] border border-[#202027]" />
  </div>
);

export default function App() {
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const { setRoutePath } = useTheme();

  useEffect(() => {
    setRoutePath(currentPath);
    const isPortalRoute =
      currentPath.startsWith('/admin') ||
      currentPath.startsWith('/client') ||
      currentPath.startsWith('/trainer') ||
      currentPath.startsWith('/platform') ||
      currentPath === '/account';
    if (!isPortalRoute && typeof document !== 'undefined') {
      document.title = `${DEFAULT_SAAS_BRAND.appName} | ${DEFAULT_SAAS_BRAND.subtitle}`;
      const iconLink = document.querySelector("link[rel~='icon']");
      if (iconLink) {
        iconLink.href = DEFAULT_SAAS_BRAND.faviconSvgPath;
      }
    }
  }, [currentPath, setRoutePath]);

  const splitPathAndSearch = (rawPath) => {
    const str = String(rawPath || '/');
    const qIdx = str.indexOf('?');
    const rawPathname = qIdx === -1 ? str : str.slice(0, qIdx);
    const search = qIdx === -1 ? '' : str.slice(qIdx);
    const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, '') || '/' : rawPathname || '/';
    return { pathname, search };
  };

  // Route Guard: verify authentication and role permissions
  const checkRoutePermission = (rawPath) => {
    const { pathname: path } = splitPathAndSearch(rawPath);
    const isAuthed = authService.isAuthenticated();
    const user = authService.getUser();
    const role = user ? user.role : null;
    const authSubject = user || role;

    if (path === '/platform/login') {
      return isAuthed && authService.isPlatformRole(authSubject) ? '/platform/dashboard' : '/login';
    }

    if (path.startsWith('/platform')) {
      if (!isAuthed) {
        return '/login';
      }
      if (!authService.isPlatformRole(authSubject)) {
        return authService.getDashboardRoute(authSubject);
      }
      return path;
    }

    // Protected routes requiring authentication
    if (path.startsWith('/client') || path.startsWith('/admin') || path.startsWith('/trainer') || path === '/account' || path === '/settings/value-configuration') {
      if (!isAuthed) {
        return '/login';
      }

      if (path === '/settings/value-configuration') {
        if (!authService.isTenantAdminRole(authSubject)) {
          return authService.getDashboardRoute(authSubject);
        }
        return '/admin/settings/value-configuration';
      }

      if (path === '/admin/platform-billing') {
        if (authService.isPlatformRole(authSubject)) {
          return '/platform/plans';
        }
        return authService.getDashboardRoute(authSubject);
      }

      if (path.startsWith('/client')) {
        const isEmployeePortalOnly =
          role === 'EMPLOYEE' &&
          !authService.isTenantAdminRole(authSubject) &&
          (path === '/client' || path === '/client/dashboard' || path === '/client/settings');
        if (role !== 'CLIENT' && !isEmployeePortalOnly) {
          return authService.getDashboardRoute(authSubject);
        }
        return path;
      }

      if (path.startsWith('/admin')) {
        if (!authService.isTenantAdminRole(authSubject)) {
          return authService.getDashboardRoute(authSubject);
        }
        return path;
      }

      if (path.startsWith('/trainer')) {
        if (role !== 'TRAINER' && !authService.isTenantAdminRole(authSubject)) {
          return authService.getDashboardRoute(authSubject);
        }
        return path;
      }

      if (path === '/account') {
        return authService.getDashboardRoute(authSubject);
      }
    }

    if (path === '/membership') {
      if (isAuthed && role === 'CLIENT') {
        return '/client/membership';
      }
      return isAuthed ? authService.getDashboardRoute(authSubject) : '/login';
    }

    if (path === '/' || path === '' || path === '/pricing' || path === '/terms' || path === '/privacy') {
      return path === '' ? '/' : path;
    }

    return path;
  };

  useEffect(() => {
    const handleLocationChange = () => {
      const path = window.location.pathname;
      const validPath = checkRoutePermission(path);
      if (validPath !== path) {
        window.history.replaceState({}, '', `${validPath}${window.location.search || ''}`);
      }
      startTransition(() => {
        setCurrentPath(validPath);
      });
    };

    handleLocationChange();
    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('pageshow', handleLocationChange);
    window.addEventListener('storage', handleLocationChange);
    window.addEventListener('mm-auth-changed', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('pageshow', handleLocationChange);
      window.removeEventListener('storage', handleLocationChange);
      window.removeEventListener('mm-auth-changed', handleLocationChange);
    };
  }, []);

  // Enforce permission synchronously on render so unauthorized frames never mount lazy routes
  const resolvedPath = checkRoutePermission(currentPath);
  if (resolvedPath !== currentPath) {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', `${resolvedPath}${window.location.search || ''}`);
    }
    return <RouteFallback />;
  }

  const navigate = (rawPath) => {
    const { pathname, search } = splitPathAndSearch(rawPath);
    const validPath = checkRoutePermission(pathname);
    const nextUrl = validPath === pathname ? `${validPath}${search}` : validPath;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
      startTransition(() => {
        setCurrentPath(validPath);
      });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ── ROUTE MATCHERS ──

  // Client Application Area: Unified Layout with Dedicated Pages
  if (currentPath.startsWith('/client') || currentPath === '/account') {
    const clientUser = authService.getUser();
    const clientEnt = clientUser?.entitlements || null;
    const gateClientIfMissing = (featureCode, featureLabel, node) => {
      if (
        clientEnt &&
        !clientEnt.isLegacyUnassigned &&
        (!Array.isArray(clientEnt.features) || !clientEnt.features.includes(featureCode))
      ) {
        return (
          <FeatureUpgradeGate
            featureCode={featureCode}
            featureLabel={featureLabel}
            entitlements={clientEnt}
            onNavigate={navigate}
            portalType="client"
            dashboardPath="/client/dashboard"
          />
        );
      }
      return node;
    };

    let clientContent = null;

    if (currentPath === '/client/dashboard' || currentPath === '/client' || currentPath === '/account') {
      clientContent = <DashboardHome onNavigate={navigate} />;
    } else if (currentPath === '/client/workouts') {
      clientContent = gateClientIfMissing('WORKOUT_MANAGEMENT', 'Workout Plans & Sessions', <Workouts onNavigate={navigate} />);
    } else if (currentPath.startsWith('/client/workouts/')) {
      const workoutId = currentPath.replace('/client/workouts/', '');
      clientContent = gateClientIfMissing('WORKOUT_MANAGEMENT', 'Workout Plans & Sessions', <WorkoutDetail workoutId={workoutId} onNavigate={navigate} />);
    } else if (currentPath === '/client/attendance') {
      clientContent = gateClientIfMissing('ATTENDANCE_TRACKING', 'Attendance Tracking', <Attendance onNavigate={navigate} />);
    } else if (currentPath === '/client/biometric') {
      clientContent = gateClientIfMissing('BIOMETRIC_INTEGRATION', 'Biometric Access', <ClientBiometricAccess onNavigate={navigate} />);
    } else if (currentPath === '/client/progress') {
      clientContent = gateClientIfMissing('FITNESS_PROGRESS', 'Fitness Progress Tracking', <Progress onNavigate={navigate} />);
    } else if (currentPath === '/client/membership' || currentPath === '/client/membership/plans') {
      clientContent = gateClientIfMissing('MEMBERSHIP_MANAGEMENT', 'Membership Plans', <Membership onNavigate={navigate} />);
    } else if (currentPath === '/client/payments') {
      clientContent = gateClientIfMissing('FINANCIAL_ANALYTICS', 'Payments & Invoices', <Payments onNavigate={navigate} />);
    } else if (currentPath === '/client/my-trainer' || currentPath === '/client/trainer') {
      clientContent = gateClientIfMissing('TRAINER_MANAGEMENT', 'Personal Trainer & Bookings', <Trainer onNavigate={navigate} />);
    } else if (currentPath.startsWith('/client/my-trainer/')) {
      const selectedTrainerId = currentPath.replace('/client/my-trainer/', '');
      clientContent = gateClientIfMissing('TRAINER_MANAGEMENT', 'Personal Trainer & Bookings', <Trainer selectedTrainerId={selectedTrainerId} onNavigate={navigate} />);
    } else if (currentPath === '/client/notifications') {
      clientContent = <Notifications onNavigate={navigate} />;
    } else if (currentPath === '/client/profile') {
      clientContent = <Profile onNavigate={navigate} />;
    } else if (currentPath === '/client/settings') {
      clientContent = (
        <Settings
          onNavigate={navigate}
          onLogout={async () => {
            await authService.logout();
            navigate('/login');
          }}
        />
      );
    } else {
      clientContent = <NotFound compact path={currentPath} onNavigate={navigate} />;
    }

    return (
      <ClientLayout
        currentPath={currentPath}
        onNavigate={navigate}
        onLogout={async () => {
          await authService.logout();
          navigate('/login');
        }}
      >
        <Suspense fallback={<PortalContentFallback />}>
          {clientContent}
        </Suspense>
      </ClientLayout>
    );
  }

  // Platform Control Center Routes
  if (currentPath.startsWith('/platform')) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <PlatformControlCenter currentPath={currentPath} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Admin Application Area: Unified Multi-Branch Admin Suite
  if (currentPath.startsWith('/admin')) {
    const currentUser = authService.getUser();
    const userEnt = currentUser?.entitlements || null;
    const gateIfMissing = (featureCode, featureLabel, node) => {
      if (
        userEnt &&
        !userEnt.isLegacyUnassigned &&
        (!Array.isArray(userEnt.features) || !userEnt.features.includes(featureCode))
      ) {
        return (
          <FeatureUpgradeGate
            featureCode={featureCode}
            featureLabel={featureLabel}
            entitlements={userEnt}
            onNavigate={navigate}
          />
        );
      }
      return node;
    };

    let adminContent = null;

    if (currentPath === '/admin/dashboard' || currentPath === '/admin') {
      adminContent = <AdminDashboardHome onNavigate={navigate} />;
    } else if (currentPath === '/admin/onboarding') {
      adminContent = <AdminOnboarding onNavigate={navigate} />;
    } else if (currentPath === '/admin/settings/tenant') {
      adminContent = <AdminTenantConfiguration onNavigate={navigate} />;
    } else if (currentPath === '/admin/settings/billing') {
      adminContent = <AdminSubscriptionBilling onNavigate={navigate} />;
    } else if (currentPath === '/admin/support') {
      adminContent = <AdminSupportTickets onNavigate={navigate} />;
    } else if (currentPath === '/admin/branches') {
      adminContent = <AdminBranches onNavigate={navigate} />;
    } else if (currentPath === '/admin/clients' || currentPath.startsWith('/admin/clients/')) {
      adminContent = <AdminClients onNavigate={navigate} />;
    } else if (currentPath === '/admin/trainers' || currentPath.startsWith('/admin/trainers/')) {
      adminContent = gateIfMissing('TRAINER_MANAGEMENT', 'Trainer Management', <AdminTrainers onNavigate={navigate} />);
    } else if (currentPath === '/admin/employees') {
      adminContent = gateIfMissing('EMPLOYEE_MANAGEMENT', 'Employee Management', <AdminEmployees onNavigate={navigate} />);
    } else if (currentPath.startsWith('/admin/employees/')) {
      const empId = currentPath.replace('/admin/employees/', '').split('/')[0];
      adminContent = gateIfMissing('EMPLOYEE_MANAGEMENT', 'Employee Management', <AdminEmployeeProfile employeeId={empId} onNavigate={navigate} />);
    } else if (currentPath === '/admin/membership-plans' || currentPath.startsWith('/admin/membership-plans/')) {
      adminContent = <AdminMembershipPlans onNavigate={navigate} />;
    } else if (currentPath === '/admin/memberships') {
      adminContent = <AdminMemberships onNavigate={navigate} />;
    } else if (currentPath === '/admin/attendance') {
      adminContent = <AdminAttendance onNavigate={navigate} />;
    } else if (currentPath === '/admin/biometric' || currentPath.startsWith('/admin/biometric/')) {
      adminContent = gateIfMissing('BIOMETRIC_INTEGRATION', 'Biometric Devices & Access', <AdminBiometricDevices onNavigate={navigate} />);
    } else if (currentPath === '/admin/payments') {
      adminContent = <AdminPayments onNavigate={navigate} />;
    } else if (currentPath === '/admin/finance' || currentPath === '/admin/finance/summary') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminFinanceSummary onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/cash-approvals') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminCashApprovals onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/invoices/today') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminTodayInvoices onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/invoices') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminAllInvoices onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/collections/daily') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminDailyCollections onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/collections/monthly') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminMonthlyCollections onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/expenses') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminExpenses onNavigate={navigate} />);
    } else if (currentPath === '/admin/finance/config') {
      adminContent = gateIfMissing('FINANCIAL_ANALYTICS', 'Finance & Invoices', <AdminFinanceConfig onNavigate={navigate} />);
    } else if (currentPath === '/admin/reports' || currentPath.startsWith('/admin/reports/')) {
      const cat = currentPath.startsWith('/admin/reports/') ? currentPath.replace('/admin/reports/', '').split('/')[0] : null;
      adminContent = gateIfMissing('ADVANCED_REPORTS', 'Advanced Reports', <AdminReports initialCategory={cat || null} onNavigate={navigate} />);
    } else if (currentPath === '/admin/notifications') {
      adminContent = <AdminNotifications onNavigate={navigate} />;
    } else if (currentPath === '/admin/website/gallery') {
      adminContent = <AdminWebsiteGallery onNavigate={navigate} />;
    } else if (currentPath === '/admin/website/content') {
      adminContent = <AdminWebsiteContent onNavigate={navigate} />;
    } else if (currentPath === '/admin/settings') {
      adminContent = (
        <AdminSettings
          onNavigate={navigate}
          onLogout={async () => {
            await authService.logout();
            navigate('/login');
          }}
        />
      );
    } else if (currentPath === '/admin/settings/value-configuration') {
      adminContent = <AdminValueConfiguration onNavigate={navigate} />;
    } else if (currentPath === '/admin/settings/sms' || currentPath === '/admin/settings/communications') {
      adminContent = <AdminSmsSettings onNavigate={navigate} />;
    } else if (currentPath === '/admin/settings/whatsapp') {
      adminContent = gateIfMissing('WHATSAPP_NOTIFICATIONS', 'WhatsApp Business', <WhatsAppSettings initialTab="connection" />);
    } else if (currentPath === '/admin/settings/whatsapp/templates') {
      adminContent = gateIfMissing('WHATSAPP_NOTIFICATIONS', 'WhatsApp Business', <WhatsAppSettings initialTab="templates" />);
    } else if (currentPath === '/admin/settings/whatsapp/automation') {
      adminContent = gateIfMissing('WHATSAPP_NOTIFICATIONS', 'WhatsApp Business', <WhatsAppSettings initialTab="automation" />);
    } else if (currentPath === '/admin/settings/whatsapp/logs' || currentPath === '/admin/whatsapp/logs') {
      adminContent = gateIfMissing('WHATSAPP_NOTIFICATIONS', 'WhatsApp Business', <WhatsAppSettings initialTab="logs" />);
    } else {
      adminContent = <NotFound compact path={currentPath} onNavigate={navigate} />;
    }

    return (
      <AdminLayout
        currentPath={currentPath}
        onNavigate={navigate}
        onLogout={async () => {
          await authService.logout();
          navigate('/login');
        }}
      >
        <Suspense fallback={<PortalContentFallback />}>
          {adminContent}
        </Suspense>
      </AdminLayout>
    );
  }

  // Trainer Application Area: Unified Multi-Page Trainer Portal
  if (currentPath.startsWith('/trainer')) {
    const trainerUser = authService.getUser();
    const trainerEnt = trainerUser?.entitlements || null;
    const gateTrainerIfMissing = (featureCode, featureLabel, node) => {
      if (
        trainerEnt &&
        !trainerEnt.isLegacyUnassigned &&
        (!Array.isArray(trainerEnt.features) || !trainerEnt.features.includes(featureCode))
      ) {
        return (
          <FeatureUpgradeGate
            featureCode={featureCode}
            featureLabel={featureLabel}
            entitlements={trainerEnt}
            onNavigate={navigate}
            portalType={authService.isAdminRole(trainerUser) ? 'admin' : 'trainer'}
            dashboardPath="/trainer/dashboard"
          />
        );
      }
      return node;
    };

    let trainerContent = null;

    if (currentPath === '/trainer/dashboard' || currentPath === '/trainer') {
      trainerContent = gateTrainerIfMissing('TRAINER_MANAGEMENT', 'Trainer Portal', <TrainerDashboardHome onNavigate={navigate} />);
    } else if (currentPath.startsWith('/trainer/clients/')) {
      const clientId = currentPath.replace('/trainer/clients/', '');
      trainerContent = gateTrainerIfMissing('TRAINER_MANAGEMENT', 'Trainer Client Dossier', <TrainerClientDetail clientId={clientId} onNavigate={navigate} />);
    } else if (currentPath === '/trainer/clients') {
      trainerContent = gateTrainerIfMissing('TRAINER_MANAGEMENT', 'Trainer Clients', <TrainerClients onNavigate={navigate} />);
    } else if (currentPath === '/trainer/workouts/create') {
      trainerContent = gateTrainerIfMissing('WORKOUT_MANAGEMENT', 'Workout Plans', <TrainerWorkoutCreate workoutId="create" onNavigate={navigate} />);
    } else if (currentPath.startsWith('/trainer/workouts/')) {
      const workoutId = currentPath.replace('/trainer/workouts/', '');
      trainerContent = gateTrainerIfMissing('WORKOUT_MANAGEMENT', 'Workout Plans', <TrainerWorkoutCreate workoutId={workoutId} onNavigate={navigate} />);
    } else if (currentPath === '/trainer/workouts') {
      trainerContent = gateTrainerIfMissing('WORKOUT_MANAGEMENT', 'Workout Plans', <TrainerWorkouts onNavigate={navigate} />);
    } else if (currentPath === '/trainer/schedule') {
      trainerContent = gateTrainerIfMissing('TRAINER_MANAGEMENT', 'Trainer Schedule', <TrainerSchedule onNavigate={navigate} />);
    } else if (currentPath === '/trainer/sessions') {
      trainerContent = gateTrainerIfMissing('TRAINER_MANAGEMENT', 'Trainer Sessions', <TrainerSessions onNavigate={navigate} />);
    } else if (currentPath === '/trainer/progress') {
      trainerContent = gateTrainerIfMissing('FITNESS_PROGRESS', 'Fitness Progress Tracking', <TrainerProgress onNavigate={navigate} />);
    } else if (currentPath === '/trainer/attendance') {
      trainerContent = gateTrainerIfMissing('ATTENDANCE_TRACKING', 'Attendance Tracking', <TrainerAttendance onNavigate={navigate} />);
    } else if (currentPath === '/trainer/notifications') {
      trainerContent = <TrainerNotifications onNavigate={navigate} />;
    } else if (currentPath === '/trainer/profile') {
      trainerContent = <TrainerProfile onNavigate={navigate} />;
    } else if (currentPath === '/trainer/settings') {
      trainerContent = (
        <TrainerSettings
          onNavigate={navigate}
          onLogout={async () => {
            await authService.logout();
            navigate('/login');
          }}
        />
      );
    } else {
      trainerContent = <NotFound compact path={currentPath} onNavigate={navigate} />;
    }

    return (
      <TrainerLayout
        currentPath={currentPath}
        onNavigate={navigate}
        onLogout={async () => {
          await authService.logout();
          navigate('/login');
        }}
      >
        <Suspense fallback={<PortalContentFallback />}>
          {trainerContent}
        </Suspense>
      </TrainerLayout>
    );
  }

  const renderPublicLight = (node) => (
    <div className="mm-dashboard-theme min-h-screen">
      <Suspense fallback={<RouteFallback />}>{node}</Suspense>
    </div>
  );

  // Public Landing Page (/ and /pricing)
  if (currentPath === '/' || currentPath === '/pricing') {
    return renderPublicLight(<LandingPage onNavigate={navigate} />);
  }

  // Legal Pages (/terms and /privacy)
  if (currentPath === '/terms' || currentPath === '/privacy') {
    return renderPublicLight(
      <LegalPage type={currentPath === '/privacy' ? 'privacy' : 'terms'} onNavigate={navigate} />
    );
  }

  // Dedicated Gym Organization Registration (/register-gym, /register, /register/plan|business|owner|review|payment|success)
  const isGymRegSubpath = [
    '/register-gym',
    '/register',
    '/register/plan',
    '/register/business',
    '/register/owner',
    '/register/review',
    '/register/payment',
    '/register/success',
  ].includes(currentPath);

  if (isGymRegSubpath) {
    return renderPublicLight(<RegisterGym currentPath={currentPath} onNavigate={navigate} />);
  }

  // Dedicated Tenant Login (/login/:tenantSlug)
  if (currentPath === '/login' || currentPath.startsWith('/login/')) {
    return renderPublicLight(<Login onNavigate={navigate} />);
  }

  // Common GymOS Registration Hub (/signup)
  if (currentPath === '/signup') {
    return renderPublicLight(<Signup onNavigate={navigate} />);
  }

  // Dedicated Member Registration routes (/register-member, /register-member/:tenantSlug, /signup/:tenantSlug, /register/:tenantSlug)
  if (
    currentPath === '/register-member' ||
    currentPath.startsWith('/register-member/') ||
    currentPath.startsWith('/signup/') ||
    currentPath.startsWith('/register/')
  ) {
    return renderPublicLight(<RegisterMember onNavigate={navigate} />);
  }

  // Dedicated Account Activation route (/activate-account/:token)
  if (currentPath.startsWith('/activate-account/')) {
    const token = currentPath.replace('/activate-account/', '').split('?')[0];
    return renderPublicLight(<ActivateAccount token={token} onNavigate={navigate} />);
  }

  // Forgot & Reset Password routes
  if (currentPath === '/forgot-password') {
    return renderPublicLight(<ForgotPassword onNavigate={navigate} />);
  }

  if (currentPath.startsWith('/reset-password/')) {
    const token = currentPath.replace('/reset-password/', '').split('?')[0];
    return renderPublicLight(<ResetPassword token={token} onNavigate={navigate} />);
  }

  // Unknown top-level route: render 404 Not Found
  return renderPublicLight(<NotFound path={currentPath} onNavigate={navigate} />);
}
