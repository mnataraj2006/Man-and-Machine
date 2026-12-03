import React, { useState, useEffect, Suspense, lazy, startTransition } from 'react';

const LandingPage = lazy(() => import('./pages/LandingPage.jsx'));
const LegalPage = lazy(() => import('./pages/LegalPage.jsx'));
const FeatureUpgradeGate = lazy(() => import('./components/Admin/FeatureUpgradeGate.jsx'));
const Login = lazy(() => import('./pages/Login.jsx'));
const Signup = lazy(() => import('./pages/Signup.jsx'));
const RegisterGym = lazy(() => import('./pages/RegisterGym.jsx'));
const AdminOnboarding = lazy(() => import('./pages/Admin/Onboarding.jsx'));
const AdminTenantConfiguration = lazy(() => import('./pages/Admin/TenantConfiguration.jsx'));
const ActivateAccount = lazy(() => import('./pages/ActivateAccount.jsx'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'));
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'));
const ClientLayout = lazy(() => import('./components/Client/ClientLayout.jsx'));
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

// Admin Application Suite (lazy-loaded per route)
const AdminLayout = lazy(() => import('./components/Admin/AdminLayout.jsx'));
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
const PlatformBillingAdmin = lazy(() => import('./pages/Admin/PlatformBillingAdmin.jsx'));
const AdminSupportTickets = lazy(() => import('./pages/Admin/SupportTickets.jsx'));
const PlatformLogin = lazy(() => import('./pages/Platform/PlatformLogin.jsx'));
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

// Trainer Application Suite (lazy-loaded per route)
const TrainerLayout = lazy(() => import('./components/Trainer/TrainerLayout.jsx'));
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

const RouteFallback = () => (
  <div className="min-h-screen bg-[#090909] p-6 flex flex-col gap-4 animate-pulse">
    <div className="h-10 w-56 bg-[#181818] rounded-xl" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="h-28 bg-[#181818] rounded-2xl" />
      <div className="h-28 bg-[#181818] rounded-2xl" />
      <div className="h-28 bg-[#181818] rounded-2xl" />
      <div className="h-28 bg-[#181818] rounded-2xl" />
    </div>
    <div className="h-64 bg-[#181818] rounded-2xl" />
  </div>
);

const AdminContentFallback = () => (
  <div className="py-12 flex items-center justify-center">
    <div className="w-6 h-6 border-2 border-[#303030] border-t-[#EB3E2E] rounded-full animate-spin" />
  </div>
);

export default function App() {
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const { setRoutePath } = useTheme();

  useEffect(() => {
    setRoutePath(currentPath);
  }, [currentPath, setRoutePath]);

  const splitPathAndSearch = (rawPath) => {
    const str = String(rawPath || '/');
    const qIdx = str.indexOf('?');
    if (qIdx === -1) return { pathname: str || '/', search: '' };
    return { pathname: str.slice(0, qIdx) || '/', search: str.slice(qIdx) };
  };

  // Route Guard: verify authentication and role permissions
  const checkRoutePermission = (rawPath) => {
    const { pathname: path } = splitPathAndSearch(rawPath);
    const isAuthed = authService.isAuthenticated();
    const role = authService.getRole();

    if (path === '/platform/login') {
      return isAuthed && authService.isPlatformRole(role) ? '/platform/dashboard' : path;
    }

    if (path.startsWith('/platform')) {
      if (!isAuthed) {
        return '/platform/login';
      }
      if (!authService.isPlatformRole(role)) {
        return authService.getDashboardRoute(role);
      }
      return path;
    }

    // Protected routes requiring authentication
    if (path.startsWith('/client') || path.startsWith('/admin') || path.startsWith('/trainer') || path === '/account' || path === '/settings/value-configuration') {
      if (!isAuthed) {
        return '/login';
      }

      if (path === '/settings/value-configuration') {
        if (role !== 'ADMIN') {
          return authService.getDashboardRoute(role);
        }
        return '/admin/settings/value-configuration';
      }

      if (path === '/admin/platform-billing') {
        if (!authService.isPlatformRole(role)) {
          return authService.getDashboardRoute(role);
        }
        return path;
      }

      if (path.startsWith('/admin')) {
        if (role !== 'ADMIN' && !authService.isPlatformRole(role)) {
          return authService.getDashboardRoute(role);
        }
      }

      if (path.startsWith('/trainer')) {
        if (role !== 'TRAINER' && role !== 'ADMIN') {
          return authService.getDashboardRoute(role);
        }
      }

      if (path === '/account') {
        return authService.getDashboardRoute(role);
      }
    }

    if (path === '/membership') {
      if (isAuthed && role === 'CLIENT') {
        return '/client/membership';
      }
      return isAuthed ? authService.getDashboardRoute(role) : '/login';
    }

    if (path === '/' || path === '' || path === '/pricing' || path === '/terms' || path === '/privacy') {
      return path === '' ? '/' : path;
    }

    const isKnownPublicAuthRoute =
      path === '/' ||
      path === '/pricing' ||
      path === '/terms' ||
      path === '/privacy' ||
      path === '/login' ||
      path === '/platform/login' ||
      path.startsWith('/login/') ||
      path === '/register-gym' ||
      path === '/signup' ||
      path === '/register' ||
      path.startsWith('/signup/') ||
      path.startsWith('/register/') ||
      path === '/forgot-password' ||
      path.startsWith('/activate-account/') ||
      path.startsWith('/reset-password/');

    if (!isKnownPublicAuthRoute && !path.startsWith('/client') && !path.startsWith('/admin') && !path.startsWith('/trainer') && !path.startsWith('/platform') && path !== '/account') {
      return isAuthed ? authService.getDashboardRoute(role) : '/';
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

    // Check initial path on load
    const initialPath = window.location.pathname;
    const initialValid = checkRoutePermission(initialPath);
    if (initialValid !== initialPath) {
      window.history.replaceState({}, '', `${initialValid}${window.location.search || ''}`);
      setCurrentPath(initialValid);
    }

    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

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
    let clientContent = null;

    if (currentPath === '/client/dashboard' || currentPath === '/client' || currentPath === '/account') {
      clientContent = <DashboardHome onNavigate={navigate} />;
    } else if (currentPath === '/client/workouts') {
      clientContent = <Workouts onNavigate={navigate} />;
    } else if (currentPath.startsWith('/client/workouts/')) {
      const workoutId = currentPath.replace('/client/workouts/', '');
      clientContent = <WorkoutDetail workoutId={workoutId} onNavigate={navigate} />;
    } else if (currentPath === '/client/attendance') {
      clientContent = <Attendance onNavigate={navigate} />;
    } else if (currentPath === '/client/biometric') {
      clientContent = <ClientBiometricAccess onNavigate={navigate} />;
    } else if (currentPath === '/client/progress') {
      clientContent = <Progress onNavigate={navigate} />;
    } else if (currentPath === '/client/membership' || currentPath === '/client/membership/plans') {
      clientContent = <Membership onNavigate={navigate} />;
    } else if (currentPath === '/client/payments') {
      clientContent = <Payments onNavigate={navigate} />;
    } else if (currentPath === '/client/my-trainer' || currentPath === '/client/trainer') {
      clientContent = <Trainer onNavigate={navigate} />;
    } else if (currentPath.startsWith('/client/my-trainer/')) {
      const selectedTrainerId = currentPath.replace('/client/my-trainer/', '');
      clientContent = <Trainer selectedTrainerId={selectedTrainerId} onNavigate={navigate} />;
    } else if (currentPath === '/client/notifications') {
      clientContent = <Notifications onNavigate={navigate} />;
    } else if (currentPath === '/client/profile') {
      clientContent = <Profile onNavigate={navigate} />;
    } else if (currentPath === '/client/settings') {
      clientContent = (
        <Settings
          onNavigate={navigate}
          onLogout={() => {
            authService.logout();
            navigate('/login');
          }}
        />
      );
    } else {
      clientContent = <DashboardHome onNavigate={navigate} />;
    }

    return (
      <Suspense fallback={<RouteFallback />}>
        <ClientLayout
          currentPath={currentPath}
          onNavigate={navigate}
          onLogout={() => {
            authService.logout();
            navigate('/login');
          }}
        >
          {clientContent}
        </ClientLayout>
      </Suspense>
    );
  }

  // Platform Control Center Routes
  if (currentPath === '/platform/login') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <PlatformLogin onNavigate={navigate} />
      </Suspense>
    );
  }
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
    } else if (currentPath === '/admin/platform-billing') {
      adminContent = <PlatformBillingAdmin onNavigate={navigate} />;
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
          onLogout={() => {
            authService.logout();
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
      adminContent = <AdminDashboardHome onNavigate={navigate} />;
    }

    return (
      <Suspense fallback={<RouteFallback />}>
        <AdminLayout
          currentPath={currentPath}
          onNavigate={navigate}
          onLogout={() => {
            authService.logout();
            navigate('/login');
          }}
        >
          <Suspense fallback={<AdminContentFallback />}>
            {adminContent}
          </Suspense>
        </AdminLayout>
      </Suspense>
    );
  }

  // Trainer Application Area: Unified Multi-Page Trainer Portal
  if (currentPath.startsWith('/trainer')) {
    let trainerContent = null;

    if (currentPath === '/trainer/dashboard' || currentPath === '/trainer') {
      trainerContent = <TrainerDashboardHome onNavigate={navigate} />;
    } else if (currentPath.startsWith('/trainer/clients/')) {
      const clientId = currentPath.replace('/trainer/clients/', '');
      trainerContent = <TrainerClientDetail clientId={clientId} onNavigate={navigate} />;
    } else if (currentPath === '/trainer/clients') {
      trainerContent = <TrainerClients onNavigate={navigate} />;
    } else if (currentPath === '/trainer/workouts/create') {
      trainerContent = <TrainerWorkoutCreate workoutId="create" onNavigate={navigate} />;
    } else if (currentPath.startsWith('/trainer/workouts/')) {
      const workoutId = currentPath.replace('/trainer/workouts/', '');
      trainerContent = <TrainerWorkoutCreate workoutId={workoutId} onNavigate={navigate} />;
    } else if (currentPath === '/trainer/workouts') {
      trainerContent = <TrainerWorkouts onNavigate={navigate} />;
    } else if (currentPath === '/trainer/schedule') {
      trainerContent = <TrainerSchedule onNavigate={navigate} />;
    } else if (currentPath === '/trainer/sessions') {
      trainerContent = <TrainerSessions onNavigate={navigate} />;
    } else if (currentPath === '/trainer/progress') {
      trainerContent = <TrainerProgress onNavigate={navigate} />;
    } else if (currentPath === '/trainer/attendance') {
      trainerContent = <TrainerAttendance onNavigate={navigate} />;
    } else if (currentPath === '/trainer/notifications') {
      trainerContent = <TrainerNotifications onNavigate={navigate} />;
    } else if (currentPath === '/trainer/profile') {
      trainerContent = <TrainerProfile onNavigate={navigate} />;
    } else if (currentPath === '/trainer/settings') {
      trainerContent = (
        <TrainerSettings
          onNavigate={navigate}
          onLogout={() => {
            authService.logout();
            navigate('/login');
          }}
        />
      );
    } else {
      trainerContent = <TrainerDashboardHome onNavigate={navigate} />;
    }

    return (
      <Suspense fallback={<RouteFallback />}>
        <TrainerLayout
          currentPath={currentPath}
          onNavigate={navigate}
          onLogout={() => {
            authService.logout();
            navigate('/login');
          }}
        >
          {trainerContent}
        </TrainerLayout>
      </Suspense>
    );
  }

  // Public Landing Page (/ and /pricing)
  if (currentPath === '/' || currentPath === '/pricing') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <LandingPage onNavigate={navigate} />
      </Suspense>
    );
  }

  // Legal Pages (/terms and /privacy)
  if (currentPath === '/terms' || currentPath === '/privacy') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <LegalPage type={currentPath === '/privacy' ? 'privacy' : 'terms'} onNavigate={navigate} />
      </Suspense>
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
    return (
      <Suspense fallback={<RouteFallback />}>
        <RegisterGym onNavigate={navigate} />
      </Suspense>
    );
  }

  // Dedicated Tenant Login (/login/:tenantSlug)
  if (currentPath === '/login' || currentPath.startsWith('/login/')) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Login onNavigate={navigate} />
      </Suspense>
    );
  }

  // Dedicated Member Signup routes (/signup, /signup/:tenantSlug, /register/:tenantSlug)
  if (
    currentPath === '/signup' ||
    currentPath.startsWith('/signup/') ||
    currentPath.startsWith('/register/')
  ) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Signup onNavigate={navigate} />
      </Suspense>
    );
  }

  // Dedicated Account Activation route (/activate-account/:token)
  if (currentPath.startsWith('/activate-account/')) {
    const token = currentPath.replace('/activate-account/', '').split('?')[0];
    return (
      <Suspense fallback={<RouteFallback />}>
        <ActivateAccount token={token} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Forgot & Reset Password routes
  if (currentPath === '/forgot-password') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ForgotPassword onNavigate={navigate} />
      </Suspense>
    );
  }

  if (currentPath.startsWith('/reset-password/')) {
    const token = currentPath.replace('/reset-password/', '').split('?')[0];
    return (
      <Suspense fallback={<RouteFallback />}>
        <ResetPassword token={token} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Dedicated Login page & safe fallback
  return (
    <Suspense fallback={<RouteFallback />}>
      <Login onNavigate={navigate} />
    </Suspense>
  );
}
