import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
  X,
  Trash2,
  RotateCcw,
  KeyRound,
  Pencil,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AdminAnalyticsView, type AdminAnalyticsData } from './AdminAnalyticsView';
import type {
  AcademicYear,
  AuditLog,
  Department,
  GradeRule,
  InstitutionSettings,
  Semester,
  Subject,
} from '../types/campus';

export type AdminTab =
  | 'overview'
  | 'students'
  | 'faculty'
  | 'subjects'
  | 'examinations'
  | 'submissions'
  | 'corrections'
  | 'settings'
  | 'audit';

interface AdminDashboardProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
}

interface AdminStudentRow {
  id: string;
  roll_number: string;
  hall_ticket_number: string;
  full_name: string;
  email: string;
  phone: string;
  department_id: string;
  department_code: string;
  branch: string;
  year: number;
  current_semester_id: string;
  admission_year: number;
  semester_label: string;
  section: string;
  status: string;
  cgpa: number | null;
}

interface AdminFacultyRow {
  id: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  department_id: string;
  department_code: string;
  designation: string;
  specialization: string;
  status: 'active' | 'inactive';
  assignments: Array<{
    id: string;
    subject_code: string;
    subject_name: string;
    semester_label: string;
    section: string;
    can_enter_external: boolean;
  }>;
}

interface AdminExamRow {
  id: string;
  name: string;
  academic_year_id: string;
  academic_year_label: string;
  semester_id: string;
  semester_label: string;
  exam_type: 'regular' | 'supplementary';
  start_date: string;
  end_date: string;
  status: string;
  published_at: string | null;
  memo_prefix: string;
  marks_counts: { total: number; draft: number; submitted: number; approved: number; published: number };
}

interface SubmissionGroup {
  key: string;
  examination_id: string;
  examination_name: string;
  exam_status: string;
  semester_label: string;
  subject_id: string;
  subject_code: string;
  subject_name: string;
  internal_max: number;
  external_max: number;
  credits: number;
  status: string;
  missing_count: number;
  total_students: number;
  rows: Array<{
    mark_id: string;
    student_id: string;
    roll_number: string;
    student_name: string;
    internal_marks: number | null;
    external_marks: number | null;
    total_marks: number | null;
    status: string;
    grade: string;
    passed: boolean | null;
  }>;
}

interface CorrectionRow {
  id: string;
  roll_number: string;
  student_name: string;
  subject_code: string;
  subject_name: string;
  examination_name: string;
  internal_max: number;
  external_max: number;
  current_internal: number | null;
  current_external: number | null;
  proposed_internal: number | null;
  proposed_external: number | null;
  reason: string;
  status: string;
  admin_notes: string;
  created_at: string;
}

export function AdminDashboard({ activeTab }: AdminDashboardProps) {
  const [stats, setStats] = useState({
    total_students: 0,
    total_faculty: 0,
    total_departments: 0,
    total_examinations: 0,
    published_results: 0,
    pending_submissions: 0,
    pending_corrections: 0,
  });
  const [analytics, setAnalytics] = useState<AdminAnalyticsData | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [deptFilter, setDeptFilter] = useState('');
  const [semFilter, setSemFilter] = useState('');

  const [students, setStudents] = useState<AdminStudentRow[]>([]);
  const [faculty, setFaculty] = useState<AdminFacultyRow[]>([]);
  const [subjects, setSubjects] = useState<(Subject & { department_code: string })[]>([]);
  const [exams, setExams] = useState<AdminExamRow[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionGroup[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<InstitutionSettings | null>(null);
  const [grades, setGrades] = useState<GradeRule[]>([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    oneTimeLabel?: string;
    oneTimeValue?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modals / Inline Forms
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [newStudent, setNewStudent] = useState({
    full_name: '',
    email: '',
    roll_number: '',
    hall_ticket_number: '',
    department_id: 'dept_cse',
    branch: 'B.E. Computer Science & Engineering',
    year: 3,
    current_semester_id: 'sem_5',
    section: 'A',
  });
  const studentFileRef = useRef<HTMLInputElement | null>(null);

  const [facultyModalOpen, setFacultyModalOpen] = useState(false);
  const [newFaculty, setNewFaculty] = useState({
    full_name: '',
    email: '',
    employee_code: '',
    department_id: 'dept_cse',
    designation: 'Assistant Professor',
    specialization: '',
  });
  const [editingStudent, setEditingStudent] = useState<{
    id: string;
    full_name: string;
    email: string;
    roll_number: string;
    hall_ticket_number: string;
    phone: string;
    department_id: string;
    branch: string;
    year: number;
    current_semester_id: string;
    admission_year: number;
    section: string;
    status: 'active' | 'inactive' | 'graduated';
  } | null>(null);
  const [editingFaculty, setEditingFaculty] = useState<{
    id: string;
    full_name: string;
    email: string;
    employee_code: string;
    phone: string;
    department_id: string;
    designation: string;
    specialization: string;
    status: 'active' | 'inactive';
  } | null>(null);
  const [assignModalFacId, setAssignModalFacId] = useState<string | null>(null);
  const [newAssign, setNewAssign] = useState({
    subject_id: '',
    semester_id: 'sem_5',
    section: 'A',
    can_enter_internal: true,
    can_enter_external: true,
  });

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [newSubject, setNewSubject] = useState({
    code: '',
    name: '',
    department_id: 'dept_cse',
    semester_number: 5,
    credits: 3,
    internal_max: 40,
    external_max: 60,
    pass_internal_min: 16,
    pass_external_min: 24,
    pass_total_min: 50,
    subject_type: 'theory' as 'theory' | 'lab' | 'project',
  });

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [newExam, setNewExam] = useState({
    name: '',
    academic_year_id: 'ay_2025',
    semester_id: 'sem_5',
    exam_type: 'regular' as 'regular' | 'supplementary',
    start_date: '2026-05-10',
    end_date: '2026-05-26',
    memo_prefix: 'CR-2026',
  });

  const [notifForm, setNotifForm] = useState({
    target_role: 'student' as 'all' | 'student' | 'faculty',
    title: '',
    message: '',
    category: 'announcement' as 'result_published' | 'memo_available' | 'revaluation' | 'correction' | 'announcement',
  });

  const [editingMark, setEditingMark] = useState<{
    mark_id: string;
    label: string;
    internal: string;
    external: string;
    internal_max: number;
    external_max: number;
  } | null>(null);

  const [reviewingCorr, setReviewingCorr] = useState<CorrectionRow | null>(null);
  const [corrForm, setCorrForm] = useState({ decision: 'approved' as 'approved' | 'rejected', admin_notes: '', new_external: '' });
  const [revokeExam, setRevokeExam] = useState<AdminExamRow | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [expandedSub, setExpandedSub] = useState<string>('');
  const [auditSearch, setAuditSearch] = useState('');

  const loadOverview = useCallback(async () => {
    const params = new URLSearchParams();
    if (deptFilter) params.set('department_id', deptFilter);
    if (semFilter) params.set('semester_id', semFilter);
    const data = await apiFetch<{
      stats: typeof stats;
      analytics: AdminAnalyticsData;
      departments: Department[];
      semesters: Semester[];
      academic_years: AcademicYear[];
    }>(`/api/admin/overview?${params.toString()}`);
    setStats(data.stats);
    setAnalytics(data.analytics);
    setDepartments(data.departments);
    setSemesters(data.semesters);
    setAcademicYears(data.academic_years);
  }, [deptFilter, semFilter]);

  const loadActiveData = useCallback(async () => {
    setLoading(true);
    try {
      await loadOverview();
      if (activeTab === 'students') {
        const d = await apiFetch<{ students: AdminStudentRow[] }>('/api/admin/students');
        setStudents(d.students);
      } else if (activeTab === 'faculty') {
        const [f, s] = await Promise.all([
          apiFetch<{ faculty: AdminFacultyRow[] }>('/api/admin/faculty'),
          apiFetch<{ subjects: (Subject & { department_code: string })[] }>('/api/admin/subjects'),
        ]);
        setFaculty(f.faculty);
        setSubjects(s.subjects);
      } else if (activeTab === 'subjects') {
        const d = await apiFetch<{ subjects: (Subject & { department_code: string })[] }>('/api/admin/subjects');
        setSubjects(d.subjects);
      } else if (activeTab === 'examinations') {
        const d = await apiFetch<{ examinations: AdminExamRow[] }>('/api/admin/examinations');
        setExams(d.examinations);
      } else if (activeTab === 'submissions') {
        const d = await apiFetch<{ submissions: SubmissionGroup[] }>('/api/admin/submissions');
        setSubmissions(d.submissions);
        if (d.submissions.length > 0 && !expandedSub) {
          setExpandedSub(d.submissions[0].key);
        }
      } else if (activeTab === 'corrections') {
        const d = await apiFetch<{ requests: CorrectionRow[] }>('/api/admin/corrections');
        setCorrections(d.requests);
      } else if (activeTab === 'settings') {
        const d = await apiFetch<{ institution: InstitutionSettings; grades: GradeRule[] }>('/api/admin/settings');
        setSettings(d.institution);
        setGrades(d.grades);
      } else if (activeTab === 'audit') {
        const d = await apiFetch<{ logs: AuditLog[] }>('/api/admin/audit-logs');
        setAuditLogs(d.logs);
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load admin data.' });
    } finally {
      setLoading(false);
    }
  }, [activeTab, loadOverview, expandedSub]);

  useEffect(() => {
    void loadActiveData();
  }, [loadActiveData]);

  const handleAddStudent = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ id: string; temporary_password?: string }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify(newStudent),
      });
      setStudentModalOpen(false);
      setNewStudent({ ...newStudent, full_name: '', email: '', roll_number: '', hall_ticket_number: '' });
      setFeedback({
        type: 'success',
        text: res.temporary_password
          ? 'Student record added. Share this one-time temporary password securely (shown once):'
          : 'Student record added successfully.',
        oneTimeLabel: res.temporary_password ? 'Temporary Password' : undefined,
        oneTimeValue: res.temporary_password,
      });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to add student.' });
    } finally {
      setBusy(false);
    }
  };

  const handleImportStudents = async (file: File) => {
    setFeedback(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      const res = await apiFetch<{ imported: number; skipped: string[] }>('/api/admin/students/bulk', {
        method: 'POST',
        body: JSON.stringify({
          rows: rows.map((r) => ({
            roll_number: String(r.roll_number ?? r['Roll Number'] ?? ''),
            hall_ticket_number: String(r.hall_ticket_number ?? r['Hall Ticket'] ?? ''),
            full_name: String(r.full_name ?? r['Name'] ?? ''),
            email: String(r.email ?? r['Email'] ?? ''),
            department_code: String(r.department_code ?? r['Department'] ?? 'CSE'),
            year: r.year ?? r['Year'] ?? 1,
            section: String(r.section ?? r['Section'] ?? 'A'),
          })),
        }),
      });
      setFeedback({
        type: 'success',
        text: `Imported ${res.imported} student(s). Imported accounts can claim their own password on first sign-in.${res.skipped.length > 0 ? ` Skipped ${res.skipped.length}.` : ''}`,
      });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Student import failed.' });
    }
  };

  const handleDeactivateStudent = async (id: string) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/students/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', text: 'Student record deactivated.' });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Action failed.' });
    }
  };

  const handleAddFaculty = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ id: string; temporary_password?: string }>('/api/admin/faculty', {
        method: 'POST',
        body: JSON.stringify(newFaculty),
      });
      setFacultyModalOpen(false);
      setNewFaculty({ ...newFaculty, full_name: '', email: '', employee_code: '', specialization: '' });
      setFeedback({
        type: 'success',
        text: res.temporary_password
          ? 'Faculty member added. Share this one-time temporary password securely (shown once):'
          : 'Faculty member added successfully.',
        oneTimeLabel: res.temporary_password ? 'Temporary Password' : undefined,
        oneTimeValue: res.temporary_password,
      });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to add faculty.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/students/${editingStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingStudent),
      });
      setEditingStudent(null);
      setFeedback({ type: 'success', text: `Updated details for student ${editingStudent.roll_number.toUpperCase()}.` });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update student.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditFaculty = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingFaculty) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/faculty/${editingFaculty.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingFaculty),
      });
      setEditingFaculty(null);
      setFeedback({ type: 'success', text: `Updated details for faculty ${editingFaculty.employee_code.toUpperCase()}.` });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update faculty.' });
    } finally {
      setBusy(false);
    }
  };

  const handleIssueResetCode = async (identifier: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ reset_code: string; expires_at: string; identifier: string }>(
        '/api/admin/users/issue-reset-code',
        {
          method: 'POST',
          body: JSON.stringify({ identifier }),
        }
      );
      const expiry = new Date(res.expires_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      setFeedback({
        type: 'success',
        text: `Issued one-time reset code for ${res.identifier} (valid until ${expiry}, shown once):`,
        oneTimeLabel: 'Reset Code',
        oneTimeValue: res.reset_code,
      });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not issue reset code.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignSubject = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignModalFacId || !newAssign.subject_id) return;
    setBusy(true);
    try {
      await apiFetch('/api/admin/faculty/assignments', {
        method: 'POST',
        body: JSON.stringify({ faculty_id: assignModalFacId, ...newAssign }),
      });
      setAssignModalFacId(null);
      setFeedback({ type: 'success', text: 'Subject assigned to faculty successfully.' });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Assignment failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubject = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/admin/subjects', { method: 'POST', body: JSON.stringify(newSubject) });
      setSubjectModalOpen(false);
      setNewSubject({ ...newSubject, code: '', name: '' });
      setFeedback({ type: 'success', text: 'Subject added successfully.' });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to add subject.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateExam = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/admin/examinations', { method: 'POST', body: JSON.stringify(newExam) });
      setExamModalOpen(false);
      setNewExam({ ...newExam, name: '' });
      setFeedback({ type: 'success', text: 'Examination created and opened for marks entry.' });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to create exam.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePublishExam = async (examId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/examinations/${examId}/publish`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setFeedback({ type: 'success', text: res.message });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Publish failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeExam = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeExam) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/examinations/${revokeExam.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: revokeReason }),
      });
      setRevokeExam(null);
      setRevokeReason('');
      setFeedback({ type: 'success', text: res.message });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Revocation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmissionDecision = async (examId: string, subjectId: string, decision: 'approve' | 'reject') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/submissions/review', {
        method: 'POST',
        body: JSON.stringify({
          examination_id: examId,
          subject_id: subjectId,
          decision,
          remarks: decision === 'reject' ? 'Returned by Controller of Examinations for verification.' : '',
        }),
      });
      setFeedback({ type: 'success', text: res.message });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Review failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdminMark = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingMark) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/marks/${editingMark.mark_id}`, {
        method: 'PUT',
        body: JSON.stringify({
          internal_marks: editingMark.internal === '' ? null : Number(editingMark.internal),
          external_marks: editingMark.external === '' ? null : Number(editingMark.external),
        }),
      });
      setEditingMark(null);
      setFeedback({ type: 'success', text: 'Mark updated and logged in audit trail.' });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update mark.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReviewCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewingCorr) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/corrections/${reviewingCorr.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision: corrForm.decision,
          admin_notes: corrForm.admin_notes,
          new_external: corrForm.decision === 'approved' && corrForm.new_external !== '' ? Number(corrForm.new_external) : undefined,
        }),
      });
      setReviewingCorr(null);
      setFeedback({ type: 'success', text: `Revaluation request ${corrForm.decision}.` });
      await loadActiveData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to review request.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ institution: settings, grades }),
      });
      setFeedback({ type: 'success', text: 'Grading scale and institutional policy saved. Published results recomputed.' });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save configuration.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/admin/notifications', { method: 'POST', body: JSON.stringify(notifForm) });
      setNotifForm({ target_role: 'student', title: '', message: '', category: 'announcement' });
      setFeedback({ type: 'success', text: 'Announcement published to recipients.' });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to publish announcement.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExportReport = () => {
    if (!analytics) return;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analytics.departmentPass), 'Departments');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analytics.examSummaries), 'Examinations');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analytics.subjectPerformance), 'Subjects');
    XLSX.writeFile(wb, 'CampusResults_Institutional_Report.xlsx');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight">
            {activeTab === 'overview' && 'Administration Overview & Analytics'}
            {activeTab === 'students' && 'Student Management'}
            {activeTab === 'faculty' && 'Faculty Management'}
            {activeTab === 'subjects' && 'Subject Configuration'}
            {activeTab === 'examinations' && 'Examination Management'}
            {activeTab === 'submissions' && 'Marks Review & Approval'}
            {activeTab === 'corrections' && 'Revaluation & Announcements'}
            {activeTab === 'settings' && 'Grading Scale & Policies'}
            {activeTab === 'audit' && 'System Audit Logs'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Examination Office Control Center · Authorized administrative access
          </p>
        </div>

        {activeTab === 'overview' && analytics && (
          <button
            type="button"
            onClick={handleExportReport}
            className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Export Excel Report
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 p-3.5 rounded-xl text-sm border ${
            feedback.type === 'success'
              ? 'bg-[#E8F7F1] border-[#19A875]/30 text-[#0F5132]'
              : 'bg-[#FDECEC] border-[#DC4545]/25 text-[#991B1B]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#19A875]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC4545]" />
            )}
            <div className="space-y-1.5">
              <span>{feedback.text}</span>
              {feedback.oneTimeValue && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-xs font-semibold uppercase tracking-wide opacity-80">
                    {feedback.oneTimeLabel}:
                  </span>
                  <code className="px-2.5 py-1 rounded-md bg-white border border-[#19A875]/35 font-mono font-bold text-xs text-[#173B68] select-all">
                    {feedback.oneTimeValue}
                  </code>
                </div>
              )}
            </div>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Row on Overview */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            ['Total Students', stats.total_students, 'text-[#173B68]'],
            ['Total Faculty', stats.total_faculty, 'text-[#173B68]'],
            ['Departments', stats.total_departments, 'text-[#173B68]'],
            ['Examinations', stats.total_examinations, 'text-[#3778D5]'],
            ['Published Results', stats.published_results, 'text-[#19A875]'],
            ['Pending Marks', stats.pending_submissions, stats.pending_submissions > 0 ? 'text-[#F59E0B]' : 'text-[#19A875]'],
          ].map(([label, val, color]) => (
            <div key={String(label)} className="bg-white rounded-xl border border-[#E2E8F0] p-4">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className={`font-mono font-bold text-2xl mt-1.5 tabular-nums ${color}`}>{val}</p>
            </div>
          ))}
        </div>
      )}

      {loading && (
        <div className="h-56 bg-white rounded-xl border border-[#E2E8F0] animate-pulse" />
      )}

      {!loading && activeTab === 'overview' && analytics && (
        <AdminAnalyticsView
          analytics={analytics}
          departments={departments}
          semesters={semesters}
          deptFilter={deptFilter}
          semFilter={semFilter}
          onDeptChange={setDeptFilter}
          onSemChange={setSemFilter}
        />
      )}

      {/* STUDENTS TAB */}
      {!loading && activeTab === 'students' && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-2">
            <input
              ref={studentFileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportStudents(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => studentFileRef.current?.click()}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-2 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              Import CSV / Excel
            </button>
            <button
              type="button"
              onClick={() => setStudentModalOpen(true)}
              className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Student
            </button>
          </div>
          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5 text-left">Roll No.</th>
                  <th className="py-3 px-4 text-left">Name</th>
                  <th className="py-3 px-4 text-left">Dept / Sem</th>
                  <th className="py-3 px-4 text-left">Email</th>
                  <th className="py-3 px-4 text-right">CGPA</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5 font-mono text-xs font-semibold text-[#173B68]">{st.roll_number}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{st.full_name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {st.department_code} · Yr {st.year} · {st.semester_label}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{st.email}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                      {st.cgpa !== null ? st.cgpa.toFixed(2) : '—'}
                    </td>
                    <td className={`py-3 px-4 text-center text-xs font-semibold capitalize ${st.status === 'active' ? 'text-[#19A875]' : 'text-slate-400'}`}>
                      {st.status}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingStudent({
                              id: st.id,
                              full_name: st.full_name,
                              email: st.email,
                              roll_number: st.roll_number,
                              hall_ticket_number: st.hall_ticket_number,
                              phone: st.phone || '',
                              department_id: st.department_id,
                              branch: st.branch,
                              year: st.year,
                              current_semester_id: st.current_semester_id,
                              admission_year: st.admission_year || new Date().getFullYear(),
                              section: st.section,
                              status: (st.status as 'active' | 'inactive' | 'graduated') || 'active',
                            })
                          }
                          className="text-xs text-[#173B68] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        {st.status === 'active' && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleIssueResetCode(st.roll_number)}
                              className="text-xs text-[#3778D5] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Reset Code
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeactivateStudent(st.id)}
                              className="text-xs text-[#DC4545] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Deactivate
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FACULTY TAB */}
      {!loading && activeTab === 'faculty' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setFacultyModalOpen(true)}
              className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Faculty
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {faculty.map((f) => (
              <div key={f.id} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-mono text-xs font-semibold text-[#3778D5]">{f.employee_code}</p>
                      <span
                        className={`text-[10px] font-semibold capitalize ${
                          (f.status || 'active') === 'active' ? 'text-[#19A875]' : 'text-slate-400'
                        }`}
                      >
                        · {f.status || 'active'}
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-base text-[#173B68] mt-0.5">{f.full_name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {f.designation} · {f.department_code} · {f.email}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0 justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingFaculty({
                          id: f.id,
                          full_name: f.full_name,
                          email: f.email,
                          employee_code: f.employee_code,
                          phone: f.phone || '',
                          department_id: f.department_id,
                          designation: f.designation,
                          specialization: f.specialization,
                          status: f.status || 'active',
                        })
                      }
                      className="h-8 px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#173B68] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleIssueResetCode(f.employee_code)}
                      className="h-8 px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#3778D5] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset Code
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAssignModalFacId(f.id);
                        if (subjects.length > 0 && !newAssign.subject_id) {
                          setNewAssign((p) => ({ ...p, subject_id: subjects[0].id }));
                        }
                      }}
                      className="h-8 px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#173B68] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      Assign Subject
                    </button>
                  </div>
                </div>
                <div className="border-t border-[#EEF2F6] pt-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-600">Assigned Subjects</p>
                  {f.assignments.length === 0 ? (
                    <p className="text-xs text-slate-400">No subjects assigned.</p>
                  ) : (
                    f.assignments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between text-xs py-1">
                        <span className="text-slate-800">
                          <span className="font-mono font-semibold text-[#173B68]">{a.subject_code}</span> — {a.subject_name} (Sec {a.section})
                        </span>
                        <span className="text-slate-500 shrink-0 ml-2">
                          {a.can_enter_external ? 'Int + Ext' : 'Internal only'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBJECTS TAB */}
      {!loading && activeTab === 'subjects' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setSubjectModalOpen(true)}
              className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Subject
            </button>
          </div>
          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5 text-left">Code</th>
                  <th className="py-3 px-4 text-left">Subject Name</th>
                  <th className="py-3 px-4 text-left">Dept / Sem</th>
                  <th className="py-3 px-4 text-right">Credits</th>
                  <th className="py-3 px-4 text-right">Internal Max/Min</th>
                  <th className="py-3 px-4 text-right">External Max/Min</th>
                  <th className="py-3 px-5 text-right">Total Pass</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {subjects.map((sub) => (
                  <tr key={sub.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-5 font-mono text-xs font-semibold text-[#173B68]">{sub.code}</td>
                    <td className="py-2.5 px-4 text-slate-900">{sub.name}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {sub.department_code} · Sem {sub.semester_number}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">{sub.credits}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                      {sub.internal_max} / {sub.pass_internal_min}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                      {sub.external_max} / {sub.pass_external_min}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono text-xs font-semibold tabular-nums">
                      {sub.pass_total_min}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EXAMINATIONS TAB */}
      {!loading && activeTab === 'examinations' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setExamModalOpen(true)}
              className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Create Examination
            </button>
          </div>
          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5 text-left">Examination Name</th>
                  <th className="py-3 px-4 text-left">Year / Semester</th>
                  <th className="py-3 px-4 text-left">Dates</th>
                  <th className="py-3 px-4 text-right">Marks Progress</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {exams.map((ex) => (
                  <tr key={ex.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5">
                      <p className="font-semibold text-[#173B68]">{ex.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">Prefix: {ex.memo_prefix} · {ex.exam_type}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {ex.academic_year_label} · {ex.semester_label}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {ex.start_date} to {ex.end_date}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                      {ex.marks_counts.published > 0
                        ? `${ex.marks_counts.published} pub`
                        : `${ex.marks_counts.approved} appr · ${ex.marks_counts.submitted} sub · ${ex.marks_counts.draft} draft`}
                    </td>
                    <td
                      className={`py-3 px-4 text-center text-xs font-bold capitalize ${
                        ex.status === 'published' ? 'text-[#19A875]' : 'text-[#F59E0B]'
                      }`}
                    >
                      {ex.status.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {ex.status !== 'published' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePublishExam(ex.id)}
                          className="h-8 px-3 rounded-lg bg-[#19A875] hover:bg-[#148F63] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Publish Results
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokeExam(ex);
                            setRevokeReason('');
                          }}
                          className="h-8 px-3 rounded-lg border border-[#DC4545]/40 text-[#DC4545] hover:bg-[#FDECEC] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBMISSIONS REVIEW TAB */}
      {!loading && activeTab === 'submissions' && (
        <div className="space-y-4">
          {submissions.map((sub) => (
            <div key={sub.key} className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
              <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6]">
                <button
                  type="button"
                  onClick={() => setExpandedSub(expandedSub === sub.key ? '' : sub.key)}
                  className="text-left cursor-pointer"
                >
                  <p className="font-display font-bold text-sm text-[#173B68]">
                    {sub.subject_code} — {sub.subject_name}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {sub.examination_name} · {sub.total_students} students · {sub.missing_count} missing · Status:{' '}
                    <span className="font-semibold capitalize text-slate-800">{sub.status}</span>
                  </p>
                </button>
                {sub.status !== 'published' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSubmissionDecision(sub.examination_id, sub.subject_id, 'reject')}
                      className="h-8 px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Return
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSubmissionDecision(sub.examination_id, sub.subject_id, 'approve')}
                      className="h-8 px-3 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold cursor-pointer"
                    >
                      Approve Marks
                    </button>
                  </div>
                )}
              </div>
              {expandedSub === sub.key && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-slate-600 font-semibold">
                        <th className="py-2.5 px-6 text-left">Roll No.</th>
                        <th className="py-2.5 px-4 text-left">Student</th>
                        <th className="py-2.5 px-4 text-right">Internal</th>
                        <th className="py-2.5 px-4 text-right">External</th>
                        <th className="py-2.5 px-4 text-right">Total</th>
                        <th className="py-2.5 px-4 text-center">Grade</th>
                        <th className="py-2.5 px-6 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F6]">
                      {sub.rows.map((r) => (
                        <tr key={r.mark_id}>
                          <td className="py-2.5 px-6 font-mono font-semibold text-[#173B68]">{r.roll_number}</td>
                          <td className="py-2.5 px-4 text-slate-800">{r.student_name}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.internal_marks ?? '—'}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.external_marks ?? '—'}</td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">{r.total_marks ?? '—'}</td>
                          <td className={`py-2.5 px-4 text-center font-bold ${r.passed === false ? 'text-[#DC4545]' : 'text-[#173B68]'}`}>
                            {r.grade}
                          </td>
                          <td className="py-2.5 px-6 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingMark({
                                  mark_id: r.mark_id,
                                  label: `${r.roll_number} — ${sub.subject_code}`,
                                  internal: r.internal_marks !== null ? String(r.internal_marks) : '',
                                  external: r.external_marks !== null ? String(r.external_marks) : '',
                                  internal_max: sub.internal_max,
                                  external_max: sub.external_max,
                                })
                              }
                              className="text-[#3778D5] font-semibold hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* CORRECTIONS & ANNOUNCEMENTS TAB */}
      {!loading && activeTab === 'corrections' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0]">
              <h2 className="font-display font-bold text-base text-[#173B68]">Revaluation &amp; Correction Requests</h2>
            </div>
            <div className="divide-y divide-[#EEF2F6]">
              {corrections.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">No correction requests submitted.</div>
              ) : (
                corrections.map((c) => (
                  <div key={c.id} className="p-5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm text-[#173B68]">
                          {c.roll_number} · {c.student_name} — {c.subject_code}
                        </p>
                        <p className="text-xs text-slate-500">
                          {c.examination_name} · Current Int {c.current_internal} / Ext {c.current_external}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-bold uppercase ${
                          c.status === 'approved' ? 'text-[#19A875]' : c.status === 'rejected' ? 'text-[#DC4545]' : 'text-[#F59E0B]'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">{c.reason}</p>
                    {c.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewingCorr(c);
                          setCorrForm({
                            decision: 'approved',
                            admin_notes: '',
                            new_external: String(c.proposed_external ?? c.current_external ?? ''),
                          });
                        }}
                        className="mt-1 h-8 px-3 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer"
                      >
                        Review Request
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white rounded-xl border border-[#E2E8F0] p-6">
            <h2 className="font-display font-bold text-base text-[#173B68] mb-4">Broadcast Notification</h2>
            <form onSubmit={handleBroadcast} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Audience</label>
                <select
                  value={notifForm.target_role}
                  onChange={(e) => setNotifForm({ ...notifForm, target_role: e.target.value as 'all' | 'student' | 'faculty' })}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm"
                >
                  <option value="student">All Students</option>
                  <option value="faculty">All Faculty</option>
                  <option value="all">Everyone</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={notifForm.title}
                  onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })}
                  placeholder="e.g. Semester V Schedule Update"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Message</label>
                <textarea
                  required
                  rows={4}
                  value={notifForm.message}
                  onChange={(e) => setNotifForm({ ...notifForm, message: e.target.value })}
                  placeholder="Announcement details..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-lg bg-[#3778D5] hover:bg-[#2862B8] text-white text-xs font-semibold cursor-pointer"
              >
                Send Notification
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SETTINGS & GRADING SCALE TAB */}
      {!loading && activeTab === 'settings' && settings && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <h2 className="font-display font-bold text-base text-[#173B68]">Institution &amp; Calculation Policy</h2>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Institution Name</label>
              <input
                type="text"
                value={settings.name}
                onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Controller of Examinations</label>
              <input
                type="text"
                value={settings.controller_name}
                onChange={(e) => setSettings({ ...settings, controller_name: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Grading Scale Name</label>
              <input
                type="text"
                value={settings.grading_scale_name}
                onChange={(e) => setSettings({ ...settings, grading_scale_name: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">SGPA / CGPA Rounding Decimals</label>
              <select
                value={settings.sgpa_rounding_decimals}
                onChange={(e) => setSettings({ ...settings, sgpa_rounding_decimals: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm"
              >
                <option value={1}>1 decimal (e.g. 8.4)</option>
                <option value={2}>2 decimals (e.g. 8.35)</option>
                <option value={3}>3 decimals (e.g. 8.353)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Passing Validation Rule</label>
              <select
                value={settings.pass_percentage_formula}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    pass_percentage_formula: e.target.value as 'total_and_component_min' | 'total_only',
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm"
              >
                <option value="total_and_component_min">Require internal, external &amp; total minimums</option>
                <option value="total_only">Require total marks minimum only</option>
              </select>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 pt-6">
              <input
                type="checkbox"
                checked={settings.allow_external_marks_by_faculty}
                onChange={(e) =>
                  setSettings({ ...settings, allow_external_marks_by_faculty: e.target.checked })
                }
                className="h-4 w-4 accent-[#173B68]"
              />
              Allow authorized faculty to enter external marks
            </label>
          </div>

          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0]">
              <h2 className="font-display font-bold text-base text-[#173B68]">Configured Grade Rules</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-5 text-left">Grade</th>
                    <th className="py-2.5 px-4 text-left">Label</th>
                    <th className="py-2.5 px-4 text-right">Min %</th>
                    <th className="py-2.5 px-4 text-right">Max %</th>
                    <th className="py-2.5 px-4 text-right">Grade Points</th>
                    <th className="py-2.5 px-5 text-center">Pass?</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {grades.map((g, idx) => (
                    <tr key={g.id}>
                      <td className="py-2 px-5 font-bold text-[#173B68]">{g.code}</td>
                      <td className="py-2 px-4">
                        <input
                          type="text"
                          value={g.label}
                          onChange={(e) =>
                            setGrades((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                          }
                          className="h-8 px-2 rounded border border-[#E2E8F0] text-xs"
                        />
                      </td>
                      <td className="py-2 px-4 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={g.min_percentage}
                          onChange={(e) =>
                            setGrades((prev) => prev.map((x, i) => (i === idx ? { ...x, min_percentage: Number(e.target.value) } : x)))
                          }
                          className="w-20 h-8 px-2 text-right font-mono text-xs rounded border border-[#E2E8F0]"
                        />
                      </td>
                      <td className="py-2 px-4 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={g.max_percentage}
                          onChange={(e) =>
                            setGrades((prev) => prev.map((x, i) => (i === idx ? { ...x, max_percentage: Number(e.target.value) } : x)))
                          }
                          className="w-20 h-8 px-2 text-right font-mono text-xs rounded border border-[#E2E8F0]"
                        />
                      </td>
                      <td className="py-2 px-4 text-right">
                        <input
                          type="number"
                          step="0.5"
                          value={g.grade_points}
                          onChange={(e) =>
                            setGrades((prev) => prev.map((x, i) => (i === idx ? { ...x, grade_points: Number(e.target.value) } : x)))
                          }
                          className="w-16 h-8 px-2 text-right font-mono text-xs rounded border border-[#E2E8F0]"
                        />
                      </td>
                      <td className="py-2 px-5 text-center">
                        <input
                          type="checkbox"
                          checked={g.is_pass}
                          onChange={(e) =>
                            setGrades((prev) => prev.map((x, i) => (i === idx ? { ...x, is_pass: e.target.checked } : x)))
                          }
                          className="h-4 w-4 accent-[#19A875]"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="h-10 px-5 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Policy &amp; Recompute Results
            </button>
          </div>
        </form>
      )}

      {/* AUDIT LOGS TAB */}
      {!loading && activeTab === 'audit' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display font-bold text-base text-[#173B68]">Audit Logs</h2>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter logs..."
              className="h-9 px-3 rounded-lg border border-[#CBD5E1] text-xs w-60"
            />
          </div>
          <div className="divide-y divide-[#EEF2F6]">
            {auditLogs
              .filter((l) => !auditSearch || JSON.stringify(l).toLowerCase().includes(auditSearch.toLowerCase()))
              .map((log) => (
                <div key={log.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{log.details}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {log.action.replace(/_/g, ' ')} · {log.actor_name} ({log.actor_role})
                    </p>
                  </div>
                  <p className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                    {new Date(log.created_at).toLocaleString('en-IN')}
                  </p>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ADD STUDENT MODAL */}
      {studentModalOpen && (
        <ModalShell title="Add New Student" onClose={() => setStudentModalOpen(false)}>
          <form onSubmit={handleAddStudent} className="space-y-3 text-sm">
            <input required placeholder="Full Name" value={newStudent.full_name} onChange={(e) => setNewStudent({ ...newStudent, full_name: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Roll Number (e.g. 22CS108)" value={newStudent.roll_number} onChange={(e) => setNewStudent({ ...newStudent, roll_number: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <input required placeholder="Hall Ticket No." value={newStudent.hall_ticket_number} onChange={(e) => setNewStudent({ ...newStudent, hall_ticket_number: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            </div>
            <input required type="email" placeholder="College Email" value={newStudent.email} onChange={(e) => setNewStudent({ ...newStudent, email: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-2 gap-3">
              <select value={newStudent.department_id} onChange={(e) => {
                const d = departments.find((x) => x.id === e.target.value);
                setNewStudent({ ...newStudent, department_id: e.target.value, branch: d ? `B.E. ${d.name}` : newStudent.branch });
              }} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
              </select>
              <select value={newStudent.current_semester_id} onChange={(e) => setNewStudent({ ...newStudent, current_semester_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="number" min={1} max={4} value={newStudent.year} onChange={(e) => setNewStudent({ ...newStudent, year: Number(e.target.value) })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <input placeholder="Section" value={newStudent.section} onChange={(e) => setNewStudent({ ...newStudent, section: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setStudentModalOpen(false)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Save Student</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* ADD FACULTY MODAL */}
      {facultyModalOpen && (
        <ModalShell title="Add Faculty Member" onClose={() => setFacultyModalOpen(false)}>
          <form onSubmit={handleAddFaculty} className="space-y-3 text-sm">
            <input required placeholder="Full Name" value={newFaculty.full_name} onChange={(e) => setNewFaculty({ ...newFaculty, full_name: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Employee Code" value={newFaculty.employee_code} onChange={(e) => setNewFaculty({ ...newFaculty, employee_code: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <select value={newFaculty.department_id} onChange={(e) => setNewFaculty({ ...newFaculty, department_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
              </select>
            </div>
            <input required type="email" placeholder="College Email" value={newFaculty.email} onChange={(e) => setNewFaculty({ ...newFaculty, email: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <input required placeholder="Designation" value={newFaculty.designation} onChange={(e) => setNewFaculty({ ...newFaculty, designation: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <input required placeholder="Specialization" value={newFaculty.specialization} onChange={(e) => setNewFaculty({ ...newFaculty, specialization: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setFacultyModalOpen(false)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Save Faculty</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* ASSIGN SUBJECT MODAL */}
      {assignModalFacId && (
        <ModalShell title="Assign Subject to Faculty" onClose={() => setAssignModalFacId(null)}>
          <form onSubmit={handleAssignSubject} className="space-y-3 text-sm">
            <select value={newAssign.subject_id} onChange={(e) => setNewAssign({ ...newAssign, subject_id: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <select value={newAssign.semester_id} onChange={(e) => setNewAssign({ ...newAssign, semester_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              <input value={newAssign.section} onChange={(e) => setNewAssign({ ...newAssign, section: e.target.value })} placeholder="Section" className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={newAssign.can_enter_external} onChange={(e) => setNewAssign({ ...newAssign, can_enter_external: e.target.checked })} />
              Authorize external marks entry
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAssignModalFacId(null)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Assign</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* ADD SUBJECT MODAL */}
      {subjectModalOpen && (
        <ModalShell title="Add Subject" onClose={() => setSubjectModalOpen(false)}>
          <form onSubmit={handleAddSubject} className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Code (e.g. CS504)" value={newSubject.code} onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <select value={newSubject.department_id} onChange={(e) => setNewSubject({ ...newSubject, department_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
              </select>
            </div>
            <input required placeholder="Subject Name" value={newSubject.name} onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-slate-500">Semester</label>
                <input type="number" min={1} max={8} value={newSubject.semester_number} onChange={(e) => setNewSubject({ ...newSubject, semester_number: Number(e.target.value) })} className="w-full h-9 px-2 rounded-lg border border-[#CBD5E1]" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500">Credits</label>
                <input type="number" step="0.5" value={newSubject.credits} onChange={(e) => setNewSubject({ ...newSubject, credits: Number(e.target.value) })} className="w-full h-9 px-2 rounded-lg border border-[#CBD5E1]" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500">Type</label>
                <select value={newSubject.subject_type} onChange={(e) => setNewSubject({ ...newSubject, subject_type: e.target.value as 'theory' | 'lab' | 'project' })} className="w-full h-9 px-2 rounded-lg border border-[#CBD5E1] bg-white">
                  <option value="theory">Theory</option>
                  <option value="lab">Lab</option>
                  <option value="project">Project</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-slate-500">Int Max</label>
                <input type="number" value={newSubject.internal_max} onChange={(e) => setNewSubject({ ...newSubject, internal_max: Number(e.target.value) })} className="w-full h-9 px-2 rounded-lg border border-[#CBD5E1]" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500">Ext Max</label>
                <input type="number" value={newSubject.external_max} onChange={(e) => setNewSubject({ ...newSubject, external_max: Number(e.target.value) })} className="w-full h-9 px-2 rounded-lg border border-[#CBD5E1]" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500">Total Pass</label>
                <input type="number" value={newSubject.pass_total_min} onChange={(e) => setNewSubject({ ...newSubject, pass_total_min: Number(e.target.value) })} className="w-full h-9 px-2 rounded-lg border border-[#CBD5E1]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSubjectModalOpen(false)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Save Subject</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* CREATE EXAM MODAL */}
      {examModalOpen && (
        <ModalShell title="Create Examination" onClose={() => setExamModalOpen(false)}>
          <form onSubmit={handleCreateExam} className="space-y-3 text-sm">
            <input required placeholder="Examination Name" value={newExam.name} onChange={(e) => setNewExam({ ...newExam, name: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-2 gap-3">
              <select value={newExam.academic_year_id} onChange={(e) => setNewExam({ ...newExam, academic_year_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {academicYears.map((ay) => <option key={ay.id} value={ay.id}>{ay.code}</option>)}
              </select>
              <select value={newExam.semester_id} onChange={(e) => setNewExam({ ...newExam, semester_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="date" value={newExam.start_date} onChange={(e) => setNewExam({ ...newExam, start_date: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <input type="date" value={newExam.end_date} onChange={(e) => setNewExam({ ...newExam, end_date: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExamModalOpen(false)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Create</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* EDIT MARK MODAL */}
      {editingMark && (
        <ModalShell title={`Edit Mark: ${editingMark.label}`} onClose={() => setEditingMark(null)}>
          <form onSubmit={handleSaveAdminMark} className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-600">Internal (Max {editingMark.internal_max})</label>
                <input type="number" min={0} max={editingMark.internal_max} value={editingMark.internal} onChange={(e) => setEditingMark({ ...editingMark, internal: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono" />
              </div>
              <div>
                <label className="text-xs text-slate-600">External (Max {editingMark.external_max})</label>
                <input type="number" min={0} max={editingMark.external_max} value={editingMark.external} onChange={(e) => setEditingMark({ ...editingMark, external: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingMark(null)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Update Mark</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* REVIEW CORRECTION MODAL */}
      {reviewingCorr && (
        <ModalShell title={`Review Revaluation: ${reviewingCorr.subject_code}`} onClose={() => setReviewingCorr(null)}>
          <form onSubmit={handleReviewCorrection} className="space-y-3 text-sm">
            <p className="text-xs text-slate-600">Student: {reviewingCorr.roll_number} — {reviewingCorr.student_name}</p>
            <select value={corrForm.decision} onChange={(e) => setCorrForm({ ...corrForm, decision: e.target.value as 'approved' | 'rejected' })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
              <option value="approved">Approve &amp; Recompute Result</option>
              <option value="rejected">Reject Request</option>
            </select>
            {corrForm.decision === 'approved' && (
              <div>
                <label className="text-xs text-slate-600">Revised External Marks (Max {reviewingCorr.external_max})</label>
                <input type="number" min={0} max={reviewingCorr.external_max} value={corrForm.new_external} onChange={(e) => setCorrForm({ ...corrForm, new_external: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono" />
              </div>
            )}
            <textarea rows={3} placeholder="Official remarks..." value={corrForm.admin_notes} onChange={(e) => setCorrForm({ ...corrForm, admin_notes: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReviewingCorr(null)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Submit Decision</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* REVOKE PUBLICATION MODAL */}
      {revokeExam && (
        <ModalShell title="Revoke Published Results" onClose={() => setRevokeExam(null)}>
          <form onSubmit={handleRevokeExam} className="space-y-3 text-sm">
            <p className="text-xs text-slate-600">
              Revoking <strong>{revokeExam.name}</strong> hides it from students and returns marks to authorized review.
            </p>
            <textarea required minLength={5} rows={3} placeholder="Required justification for audit log..." value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRevokeExam(null)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#DC4545] text-white text-xs font-semibold cursor-pointer">Confirm Revocation</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* EDIT STUDENT MODAL */}
      {editingStudent && (
        <ModalShell title={`Edit Student · ${editingStudent.roll_number}`} onClose={() => setEditingStudent(null)}>
          <form onSubmit={handleSaveEditStudent} className="space-y-3 text-sm">
            <input required placeholder="Full Name" value={editingStudent.full_name} onChange={(e) => setEditingStudent({ ...editingStudent, full_name: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Roll Number" value={editingStudent.roll_number} onChange={(e) => setEditingStudent({ ...editingStudent, roll_number: e.target.value.toUpperCase() })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs" />
              <input required placeholder="Hall Ticket No." value={editingStudent.hall_ticket_number} onChange={(e) => setEditingStudent({ ...editingStudent, hall_ticket_number: e.target.value.toUpperCase() })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input required type="email" placeholder="College Email" value={editingStudent.email} onChange={(e) => setEditingStudent({ ...editingStudent, email: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <input placeholder="Phone Number" value={editingStudent.phone} onChange={(e) => setEditingStudent({ ...editingStudent, phone: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={editingStudent.department_id} onChange={(e) => {
                const d = departments.find((x) => x.id === e.target.value);
                setEditingStudent({ ...editingStudent, department_id: e.target.value, branch: d ? `B.E. ${d.name}` : editingStudent.branch });
              }} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.short_name}</option>)}
              </select>
              <select value={editingStudent.current_semester_id} onChange={(e) => setEditingStudent({ ...editingStudent, current_semester_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
            <input required placeholder="Branch / Program" value={editingStudent.branch} onChange={(e) => setEditingStudent({ ...editingStudent, branch: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-3 gap-3">
              <input type="number" min={1} max={4} value={editingStudent.year} onChange={(e) => setEditingStudent({ ...editingStudent, year: Number(e.target.value) })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" title="Year" />
              <input placeholder="Section" value={editingStudent.section} onChange={(e) => setEditingStudent({ ...editingStudent, section: e.target.value.toUpperCase() })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] uppercase" title="Section" />
              <input type="number" min={2000} max={2035} value={editingStudent.admission_year} onChange={(e) => setEditingStudent({ ...editingStudent, admission_year: Number(e.target.value) })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs" title="Admission Year" />
            </div>
            <select value={editingStudent.status} onChange={(e) => setEditingStudent({ ...editingStudent, status: e.target.value as 'active' | 'inactive' | 'graduated' })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
              <option value="active">Active</option>
              <option value="graduated">Graduated</option>
              <option value="inactive">Inactive</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingStudent(null)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Save Changes</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* EDIT FACULTY MODAL */}
      {editingFaculty && (
        <ModalShell title={`Edit Faculty · ${editingFaculty.employee_code}`} onClose={() => setEditingFaculty(null)}>
          <form onSubmit={handleSaveEditFaculty} className="space-y-3 text-sm">
            <input required placeholder="Full Name" value={editingFaculty.full_name} onChange={(e) => setEditingFaculty({ ...editingFaculty, full_name: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Employee Code" value={editingFaculty.employee_code} onChange={(e) => setEditingFaculty({ ...editingFaculty, employee_code: e.target.value.toUpperCase() })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs" />
              <select value={editingFaculty.department_id} onChange={(e) => setEditingFaculty({ ...editingFaculty, department_id: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.short_name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input required type="email" placeholder="College Email" value={editingFaculty.email} onChange={(e) => setEditingFaculty({ ...editingFaculty, email: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
              <input placeholder="Phone Number" value={editingFaculty.phone} onChange={(e) => setEditingFaculty({ ...editingFaculty, phone: e.target.value })} className="h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            </div>
            <input required placeholder="Designation" value={editingFaculty.designation} onChange={(e) => setEditingFaculty({ ...editingFaculty, designation: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <input required placeholder="Specialization" value={editingFaculty.specialization} onChange={(e) => setEditingFaculty({ ...editingFaculty, specialization: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]" />
            <select value={editingFaculty.status} onChange={(e) => setEditingFaculty({ ...editingFaculty, status: e.target.value as 'active' | 'inactive' })} className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white">
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingFaculty(null)} className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold cursor-pointer">Save Changes</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
      <div className="w-full max-w-md bg-white rounded-xl border border-[#E2E8F0] shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <h3 className="font-display font-bold text-base text-[#173B68]">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}
