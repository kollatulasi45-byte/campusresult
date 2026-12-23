import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Calculator,
  Bot,
  BookOpen,
  ClipboardEdit,
  History,
  Users,
  GraduationCap,
  CalendarClock,
  CheckSquare,
  BellRing,
  Sliders,
  UserCog,
} from 'lucide-react';
import { apiFetch, setSessionToken } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { AppShell, type NavItem, type NotificationItem } from './components/AppShell';
import { StudentDashboard, type StudentDashboardPayload } from './components/StudentDashboard';
import { StudentResultsPage } from './components/StudentResultsPage';
import { SgpaCalculatorPage } from './components/SgpaCalculatorPage';
import { AiCommandCenter } from './components/AiCommandCenter';
import { FacultyDashboard } from './components/FacultyDashboard';
import { AdminDashboard, type AdminTab } from './components/AdminDashboard';
import { AdminPeopleEditorPage } from './components/AdminPeopleEditorPage';
import { MarksMemoModal } from './components/MarksMemoModal';
import { ProfileModal } from './components/ProfileModal';
import type {
  AcademicYear,
  AuthSessionUser,
  GradeRule,
  InstitutionSettings,
  PublishedSemesterResult,
} from './types/campus';

interface StudentFullPayload extends StudentDashboardPayload {
  grading_scale: GradeRule[];
  institution: InstitutionSettings;
  academic_years: AcademicYear[];
  correction_requests: Array<{
    id: string;
    subject_code: string;
    subject_name: string;
    examination_name: string;
    status: string;
    reason: string;
    admin_notes: string;
    created_at: string;
  }>;
}

export default function App() {
  const [session, setSession] = useState<AuthSessionUser | null>(null);
  const [publicInstitutionName, setPublicInstitutionName] = useState<string>('');
  const [activeRoute, setActiveRoute] = useState<string>('dashboard');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);

  // Student-scoped state
  const [studentData, setStudentData] = useState<StudentFullPayload | null>(null);
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentError, setStudentError] = useState<string | null>(null);
  const [memoResult, setMemoResult] = useState<PublishedSemesterResult | null>(null);

  useEffect(() => {
    apiFetch<{ institution: { name: string } }>('/api/config/public')
      .then((d) => setPublicInstitutionName(d.institution.name))
      .catch(() => {});
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await apiFetch<{ notifications: NotificationItem[]; unread_count: number }>(
        '/api/notifications'
      );
      setNotifications(data.notifications);
      setUnreadCount(data.unread_count);
    } catch {
      // ignore background notification error
    }
  }, []);

  const loadStudentData = useCallback(async () => {
    setStudentLoading(true);
    setStudentError(null);
    try {
      const data = await apiFetch<StudentFullPayload>('/api/student/dashboard');
      setStudentData(data);
    } catch (err: unknown) {
      setStudentError(err instanceof Error ? err.message : 'Unable to load academic records.');
    } finally {
      setStudentLoading(false);
    }
  }, []);

  const handleAuthenticated = useCallback(
    (token: string, user: AuthSessionUser) => {
      setSessionToken(token);
      setSession(user);
      setActiveRoute(user.profile.role === 'faculty' ? 'overview' : user.profile.role === 'admin' ? 'overview' : 'dashboard');
    },
    []
  );

  const handleLogout = useCallback(() => {
    setSessionToken(null);
    setSession(null);
    setStudentData(null);
    setNotifications([]);
    setUnreadCount(0);
    setMemoResult(null);
    setProfileOpen(false);
  }, []);

  useEffect(() => {
    if (!session?.profile) return;
    void loadNotifications();
    if (session.profile.role === 'student') {
      void loadStudentData();
    }
  }, [session, loadNotifications, loadStudentData]);

  const handleMarkRead = async (id: string) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
    void loadNotifications();
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    void loadNotifications();
  };

  const navItems = useMemo<NavItem[]>(() => {
    if (!session?.profile) return [];
    if (session.profile.role === 'student') {
      return [
        { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
        { id: 'results', label: 'My Results', icon: <FileSpreadsheet className="h-4 w-4" /> },
        { id: 'calculator', label: 'SGPA Calculator', icon: <Calculator className="h-4 w-4" /> },
        { id: 'assistant', label: 'AI Agent', icon: <Bot className="h-4 w-4" /> },
      ];
    }
    if (session.profile.role === 'faculty') {
      return [
        { id: 'overview', label: 'Assigned Subjects', icon: <BookOpen className="h-4 w-4" /> },
        { id: 'marks', label: 'Marks Entry', icon: <ClipboardEdit className="h-4 w-4" /> },
        { id: 'audit', label: 'Audit History', icon: <History className="h-4 w-4" /> },
        { id: 'assistant', label: 'AI Agent', icon: <Bot className="h-4 w-4" /> },
      ];
    }
    return [
      { id: 'overview', label: 'Overview & Analytics', icon: <LayoutDashboard className="h-4 w-4" /> },
      { id: 'assistant', label: 'AI Command Center', icon: <Bot className="h-4 w-4" /> },
      { id: 'people-editor', label: 'Edit Students & Faculty', icon: <UserCog className="h-4 w-4" /> },
      { id: 'students', label: 'Students', icon: <GraduationCap className="h-4 w-4" /> },
      { id: 'faculty', label: 'Faculty', icon: <Users className="h-4 w-4" /> },
      { id: 'subjects', label: 'Subjects', icon: <BookOpen className="h-4 w-4" /> },
      { id: 'examinations', label: 'Examinations', icon: <CalendarClock className="h-4 w-4" /> },
      { id: 'submissions', label: 'Marks Approval', icon: <CheckSquare className="h-4 w-4" /> },
      { id: 'corrections', label: 'Revaluation & Notices', icon: <BellRing className="h-4 w-4" /> },
      { id: 'settings', label: 'Grading Settings', icon: <Sliders className="h-4 w-4" /> },
      { id: 'audit', label: 'Audit Logs', icon: <History className="h-4 w-4" /> },
    ];
  }, [session]);

  if (!session?.profile) {
    return <AuthScreen institutionName={publicInstitutionName} onAuthenticated={handleAuthenticated} />;
  }

  const activeNav = navItems.find((n) => n.id === activeRoute) || navItems[0];
  const breadcrumbSection =
    session.profile.role === 'student'
      ? 'Student Portal'
      : session.profile.role === 'faculty'
      ? 'Faculty Workspace'
      : 'Administration';

  return (
    <>
      <AppShell
        session={session}
        navItems={navItems}
        activeRoute={activeRoute}
        onNavigate={setActiveRoute}
        pageTitle={activeNav?.label || 'Dashboard'}
        breadcrumbSection={breadcrumbSection}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkRead={handleMarkRead}
        onMarkAllRead={handleMarkAllRead}
        onOpenProfile={() => setProfileOpen(true)}
        onLogout={handleLogout}
      >
        {activeRoute === 'assistant' ? (
          <AiCommandCenter
            userRole={session.profile.role}
            userName={session.profile.full_name}
            onDataChanged={() => {
              void loadNotifications();
              if (session.profile.role === 'student') {
                void loadStudentData();
              }
              apiFetch<{ user: AuthSessionUser }>('/api/auth/me')
                .then((data) => {
                  if (data?.user?.profile) {
                    setSession(data.user);
                  }
                })
                .catch(() => {});
            }}
          />
        ) : session.profile.role === 'student' ? (
          <>
            {activeRoute === 'dashboard' && (
              <StudentDashboard
                session={session}
                data={studentData}
                loading={studentLoading}
                error={studentError}
                notifications={notifications}
                onViewResults={() => setActiveRoute('results')}
                onDownloadMemo={(r) => setMemoResult(r)}
              />
            )}
            {activeRoute === 'results' && studentData && (
              <StudentResultsPage
                session={session}
                results={studentData.published_results}
                academicYears={studentData.academic_years}
                correctionRequests={studentData.correction_requests}
                onDownloadMemo={(r) => setMemoResult(r)}
                onRefresh={() => {
                  void loadStudentData();
                  void loadNotifications();
                }}
              />
            )}
            {activeRoute === 'calculator' && studentData && (
              <SgpaCalculatorPage
                results={studentData.published_results}
                gradingScale={studentData.grading_scale}
                institution={studentData.institution}
              />
            )}
          </>
        ) : session.profile.role === 'faculty' ? (
          <FacultyDashboard
            session={session}
            activeTab={(activeRoute as 'overview' | 'marks' | 'audit') || 'overview'}
            onTabChange={(t) => setActiveRoute(t)}
          />
        ) : activeRoute === 'people-editor' ? (
          <AdminPeopleEditorPage />
        ) : (
          <AdminDashboard
            activeTab={(activeRoute as AdminTab) || 'overview'}
            onTabChange={(t) => setActiveRoute(t)}
          />
        )}
      </AppShell>

      {memoResult && (
        <MarksMemoModal
          session={session}
          result={memoResult}
          onClose={() => setMemoResult(null)}
        />
      )}

      {profileOpen && (
        <ProfileModal
          session={session}
          onClose={() => setProfileOpen(false)}
          onUpdated={(updated) => setSession(updated)}
        />
      )}
    </>
  );
}
