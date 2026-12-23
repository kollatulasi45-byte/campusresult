import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Search,
  GraduationCap,
  Users,
  Save,
  RotateCcw,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  BookOpen,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Department, Semester } from '../types/campus';

export interface EditableStudentRow {
  id: string;
  roll_number: string;
  hall_ticket_number: string;
  full_name: string;
  email: string;
  phone: string;
  department_id: string;
  department_code: string;
  department_name?: string;
  branch: string;
  year: number;
  current_semester_id: string;
  admission_year: number;
  semester_label: string;
  section: string;
  status: 'active' | 'inactive' | 'graduated';
  cgpa: number | null;
}

export interface EditableFacultyRow {
  id: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  department_id: string;
  department_code: string;
  department_name?: string;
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

type SelectedPerson =
  | { role: 'student'; id: string }
  | { role: 'faculty'; id: string };

interface StudentFormState {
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
}

interface FacultyFormState {
  full_name: string;
  email: string;
  employee_code: string;
  phone: string;
  department_id: string;
  designation: string;
  specialization: string;
  status: 'active' | 'inactive';
}

function toStudentForm(s: EditableStudentRow): StudentFormState {
  return {
    full_name: s.full_name,
    email: s.email,
    roll_number: s.roll_number,
    hall_ticket_number: s.hall_ticket_number,
    phone: s.phone || '',
    department_id: s.department_id,
    branch: s.branch,
    year: s.year,
    current_semester_id: s.current_semester_id,
    admission_year: s.admission_year || new Date().getFullYear(),
    section: s.section,
    status: s.status,
  };
}

function toFacultyForm(f: EditableFacultyRow): FacultyFormState {
  return {
    full_name: f.full_name,
    email: f.email,
    employee_code: f.employee_code,
    phone: f.phone || '',
    department_id: f.department_id,
    designation: f.designation,
    specialization: f.specialization,
    status: f.status || 'active',
  };
}

function statusBadgeClass(status: string) {
  if (status === 'active') return 'bg-[#E8F7F1] text-[#0F5132] border-[#19A875]/30';
  if (status === 'graduated') return 'bg-[#EBF2FC] text-[#173B68] border-[#3778D5]/30';
  return 'bg-slate-100 text-slate-600 border-slate-300';
}

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U';
}

export function AdminPeopleEditorPage() {
  const [students, setStudents] = useState<EditableStudentRow[]>([]);
  const [faculty, setFaculty] = useState<EditableFacultyRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'faculty'>('all');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState<SelectedPerson | null>(null);
  const [studentForm, setStudentForm] = useState<StudentFormState | null>(null);
  const [facultyForm, setFacultyForm] = useState<FacultyFormState | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    oneTimeValue?: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [overviewRes, stuRes, facRes] = await Promise.all([
        apiFetch<{ departments: Department[]; semesters: Semester[] }>('/api/admin/overview'),
        apiFetch<{ students: EditableStudentRow[] }>('/api/admin/students'),
        apiFetch<{ faculty: EditableFacultyRow[] }>('/api/admin/faculty'),
      ]);
      setDepartments(overviewRes.departments);
      setSemesters(overviewRes.semesters);
      setStudents(stuRes.students);
      setFaculty(facRes.faculty);

      setSelected((prev) => {
        if (prev) {
          if (prev.role === 'student' && stuRes.students.some((s) => s.id === prev.id)) return prev;
          if (prev.role === 'faculty' && facRes.faculty.some((f) => f.id === prev.id)) return prev;
        }
        if (stuRes.students.length > 0) return { role: 'student', id: stuRes.students[0].id };
        if (facRes.faculty.length > 0) return { role: 'faculty', id: facRes.faculty[0].id };
        return null;
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load student and faculty directory.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedStudent = useMemo(
    () => (selected?.role === 'student' ? students.find((s) => s.id === selected.id) || null : null),
    [selected, students]
  );

  const selectedFaculty = useMemo(
    () => (selected?.role === 'faculty' ? faculty.find((f) => f.id === selected.id) || null : null),
    [selected, faculty]
  );

  useEffect(() => {
    if (selectedStudent) {
      setStudentForm(toStudentForm(selectedStudent));
      setFacultyForm(null);
    } else if (selectedFaculty) {
      setFacultyForm(toFacultyForm(selectedFaculty));
      setStudentForm(null);
    } else {
      setStudentForm(null);
      setFacultyForm(null);
    }
  }, [selectedStudent, selectedFaculty]);

  const isDirty = useMemo(() => {
    if (selectedStudent && studentForm) {
      return JSON.stringify(toStudentForm(selectedStudent)) !== JSON.stringify(studentForm);
    }
    if (selectedFaculty && facultyForm) {
      return JSON.stringify(toFacultyForm(selectedFaculty)) !== JSON.stringify(facultyForm);
    }
    return false;
  }, [selectedStudent, studentForm, selectedFaculty, facultyForm]);

  const directoryItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const stuItems = students.map((s) => ({
      role: 'student' as const,
      id: s.id,
      code: s.roll_number,
      name: s.full_name,
      email: s.email,
      phone: s.phone || '',
      department_id: s.department_id,
      subtitle: `${s.department_code} · Yr ${s.year} · Sec ${s.section}`,
      status: s.status,
    }));
    const facItems = faculty.map((f) => ({
      role: 'faculty' as const,
      id: f.id,
      code: f.employee_code,
      name: f.full_name,
      email: f.email,
      phone: f.phone || '',
      department_id: f.department_id,
      subtitle: `${f.department_code} · ${f.designation}`,
      status: f.status || 'active',
    }));
    return [...stuItems, ...facItems].filter((item) => {
      if (roleFilter !== 'all' && item.role !== roleFilter) return false;
      if (deptFilter && item.department_id !== deptFilter) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
      );
    });
  }, [students, faculty, roleFilter, deptFilter, statusFilter, search]);

  const handleSaveStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !studentForm) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/students/${selectedStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify(studentForm),
      });
      await loadAll();
      setFeedback({
        type: 'success',
        text: `Saved updated details for ${studentForm.full_name} (${studentForm.roll_number.toUpperCase()}).`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update student details.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFaculty = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFaculty || !facultyForm) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/faculty/${selectedFaculty.id}`, {
        method: 'PUT',
        body: JSON.stringify(facultyForm),
      });
      await loadAll();
      setFeedback({
        type: 'success',
        text: `Saved updated details for ${facultyForm.full_name} (${facultyForm.employee_code.toUpperCase()}).`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update faculty details.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleIssueResetCode = async (identifier: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ reset_code: string; expires_at: string; identifier: string }>(
        '/api/admin/users/issue-reset-code',
        {
          method: 'POST',
          body: JSON.stringify({ identifier }),
        }
      );
      const expiry = new Date(res.expires_at).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setFeedback({
        type: 'success',
        text: `One-time reset code issued for ${res.identifier} (expires ${expiry}, shown once):`,
        oneTimeValue: res.reset_code,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not issue reset code.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight">
            Edit Student &amp; Faculty Details
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Select any student or faculty record to update contact information, IDs, departments, academic placement, or account status.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0]">
            <GraduationCap className="h-3.5 w-3.5 text-[#3778D5]" />
            {students.length} Students
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0]">
            <Users className="h-3.5 w-3.5 text-[#173B68]" />
            {faculty.length} Faculty
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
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
            <div className="space-y-1">
              <span>{feedback.text}</span>
              {feedback.oneTimeValue && (
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-xs font-semibold uppercase tracking-wide opacity-80">Reset Code:</span>
                  <code className="px-2.5 py-0.5 rounded bg-white border border-[#19A875]/40 font-mono font-bold text-xs text-[#173B68] select-all">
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

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-[520px] bg-white rounded-xl border border-[#E2E8F0] animate-pulse" />
          <div className="lg:col-span-7 h-[520px] bg-white rounded-xl border border-[#E2E8F0] animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Searchable Directory */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden flex flex-col max-h-[calc(100vh-220px)] min-h-[500px]">
            <div className="p-4 border-b border-[#E2E8F0] space-y-3">
              {/* Role Filter Switcher */}
              <div className="grid grid-cols-3 p-1 rounded-lg bg-[#F5F7FA] border border-[#E2E8F0] text-xs font-semibold">
                {[
                  { id: 'all', label: `All (${students.length + faculty.length})` },
                  { id: 'student', label: `Students (${students.length})` },
                  { id: 'faculty', label: `Faculty (${faculty.length})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id as 'all' | 'student' | 'faculty')}
                    className={`py-1.5 rounded-md transition cursor-pointer ${
                      roleFilter === tab.id
                        ? 'bg-white text-[#173B68] shadow-xs border border-[#E2E8F0]'
                        : 'text-slate-600 hover:text-[#173B68]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search Input */}
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, roll no., employee code, email..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                />
              </div>

              {/* Dept & Status Filters */}
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-xs text-slate-700"
                >
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.short_name}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-xs text-slate-700"
                >
                  <option value="">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="graduated">Graduated</option>
                </select>
              </div>
            </div>

            {/* Directory List */}
            <div className="overflow-y-auto divide-y divide-[#EEF2F6] flex-1">
              {directoryItems.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No student or faculty records match your filters.
                </div>
              ) : (
                directoryItems.map((item) => {
                  const isActive = selected?.role === item.role && selected.id === item.id;
                  return (
                    <button
                      key={`${item.role}-${item.id}`}
                      type="button"
                      onClick={() => {
                        setSelected({ role: item.role, id: item.id });
                        setFeedback(null);
                      }}
                      className={`w-full px-4 py-3 text-left flex items-start justify-between gap-3 transition cursor-pointer ${
                        isActive
                          ? 'bg-[#EBF2FC] border-l-4 border-l-[#3778D5] pl-3'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`h-9 w-9 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                            item.role === 'student'
                              ? 'bg-[#3778D5]/12 text-[#3778D5]'
                              : 'bg-[#173B68]/12 text-[#173B68]'
                          }`}
                        >
                          {getInitials(item.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#173B68]">
                              {item.code}
                            </span>
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              {item.role}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                          <p className="text-xs text-slate-500 truncate">{item.subtitle}</p>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-semibold capitalize px-2 py-0.5 rounded border shrink-0 mt-0.5 ${statusBadgeClass(
                          item.status
                        )}`}
                      >
                        {item.status}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT: Editor Form */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            {!selectedStudent && !selectedFaculty && (
              <div className="p-16 text-center space-y-2">
                <Users className="h-8 w-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-[#173B68]">Select a record to edit</p>
                <p className="text-xs text-slate-500">
                  Choose any student or faculty member from the directory on the left.
                </p>
              </div>
            )}

            {/* STUDENT EDITOR */}
            {selectedStudent && studentForm && (
              <form onSubmit={handleSaveStudent} className="divide-y divide-[#EEF2F6]">
                <div className="px-6 py-5 flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC]">
                  <div className="flex items-center gap-3.5">
                    <div className="h-11 w-11 rounded-xl bg-[#3778D5] text-white font-display font-bold text-sm flex items-center justify-center">
                      {getInitials(selectedStudent.full_name)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#3778D5]">
                          {selectedStudent.roll_number}
                        </span>
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Student Record
                        </span>
                        {isDirty && (
                          <span className="text-[10px] font-semibold text-[#F59E0B]">
                            • Unsaved changes
                          </span>
                        )}
                      </div>
                      <h2 className="font-display font-bold text-lg text-[#173B68]">
                        {selectedStudent.full_name}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving || selectedStudent.status !== 'active'}
                    onClick={() => void handleIssueResetCode(selectedStudent.roll_number)}
                    className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#3778D5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Issue Reset Code
                  </button>
                </div>

                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={studentForm.full_name}
                      onChange={(e) => setStudentForm({ ...studentForm, full_name: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Roll Number</label>
                    <input
                      type="text"
                      required
                      value={studentForm.roll_number}
                      onChange={(e) => setStudentForm({ ...studentForm, roll_number: e.target.value.toUpperCase() })}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Hall Ticket Number</label>
                    <input
                      type="text"
                      required
                      value={studentForm.hall_ticket_number}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, hall_ticket_number: e.target.value.toUpperCase() })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">College Email</label>
                    <input
                      type="email"
                      required
                      value={studentForm.email}
                      onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={studentForm.phone}
                      onChange={(e) => setStudentForm({ ...studentForm, phone: e.target.value })}
                      placeholder="+91 98xxx xxxxx"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                    <select
                      value={studentForm.department_id}
                      onChange={(e) => {
                        const dept = departments.find((d) => d.id === e.target.value);
                        setStudentForm({
                          ...studentForm,
                          department_id: e.target.value,
                          branch: dept ? `B.E. ${dept.name}` : studentForm.branch,
                        });
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Branch / Program</label>
                    <input
                      type="text"
                      required
                      value={studentForm.branch}
                      onChange={(e) => setStudentForm({ ...studentForm, branch: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Current Semester</label>
                    <select
                      value={studentForm.current_semester_id}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, current_semester_id: e.target.value })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    >
                      {semesters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Academic Year (1–4)</label>
                    <select
                      value={studentForm.year}
                      onChange={(e) => setStudentForm({ ...studentForm, year: Number(e.target.value) })}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    >
                      <option value={1}>Year 1</option>
                      <option value={2}>Year 2</option>
                      <option value={3}>Year 3</option>
                      <option value={4}>Year 4</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Section</label>
                    <input
                      type="text"
                      required
                      maxLength={5}
                      value={studentForm.section}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, section: e.target.value.toUpperCase() })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] uppercase focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Admission Year</label>
                    <input
                      type="number"
                      min={2000}
                      max={2035}
                      value={studentForm.admission_year}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, admission_year: Number(e.target.value) })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Account Status</label>
                    <select
                      value={studentForm.status}
                      onChange={(e) =>
                        setStudentForm({
                          ...studentForm,
                          status: e.target.value as 'active' | 'inactive' | 'graduated',
                        })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                    >
                      <option value="active">Active (can sign in &amp; view results)</option>
                      <option value="graduated">Graduated</option>
                      <option value="inactive">Inactive (sign-in disabled)</option>
                    </select>
                  </div>
                </div>

                <div className="px-6 py-4 bg-[#F8FAFC] flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    All updates are validated and logged in the system audit trail.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!isDirty || saving}
                      onClick={() => setStudentForm(toStudentForm(selectedStudent))}
                      className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                    <button
                      type="submit"
                      disabled={!isDirty || saving}
                      className="h-9 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Save Student Changes
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* FACULTY EDITOR */}
            {selectedFaculty && facultyForm && (
              <form onSubmit={handleSaveFaculty} className="divide-y divide-[#EEF2F6]">
                <div className="px-6 py-5 flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC]">
                  <div className="flex items-center gap-3.5">
                    <div className="h-11 w-11 rounded-xl bg-[#173B68] text-white font-display font-bold text-sm flex items-center justify-center">
                      {getInitials(selectedFaculty.full_name)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#173B68]">
                          {selectedFaculty.employee_code}
                        </span>
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Faculty Record
                        </span>
                        {isDirty && (
                          <span className="text-[10px] font-semibold text-[#F59E0B]">
                            • Unsaved changes
                          </span>
                        )}
                      </div>
                      <h2 className="font-display font-bold text-lg text-[#173B68]">
                        {selectedFaculty.full_name}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving || selectedFaculty.status !== 'active'}
                    onClick={() => void handleIssueResetCode(selectedFaculty.employee_code)}
                    className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#3778D5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Issue Reset Code
                  </button>
                </div>

                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={facultyForm.full_name}
                        onChange={(e) => setFacultyForm({ ...facultyForm, full_name: e.target.value })}
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Employee Code</label>
                      <input
                        type="text"
                        required
                        value={facultyForm.employee_code}
                        onChange={(e) =>
                          setFacultyForm({ ...facultyForm, employee_code: e.target.value.toUpperCase() })
                        }
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                      <select
                        value={facultyForm.department_id}
                        onChange={(e) => setFacultyForm({ ...facultyForm, department_id: e.target.value })}
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      >
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code} — {d.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">College Email</label>
                      <input
                        type="email"
                        required
                        value={facultyForm.email}
                        onChange={(e) => setFacultyForm({ ...facultyForm, email: e.target.value })}
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
                      <input
                        type="text"
                        value={facultyForm.phone}
                        onChange={(e) => setFacultyForm({ ...facultyForm, phone: e.target.value })}
                        placeholder="+91 98xxx xxxxx"
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Designation</label>
                      <input
                        type="text"
                        required
                        value={facultyForm.designation}
                        onChange={(e) => setFacultyForm({ ...facultyForm, designation: e.target.value })}
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Account Status</label>
                      <select
                        value={facultyForm.status}
                        onChange={(e) =>
                          setFacultyForm({ ...facultyForm, status: e.target.value as 'active' | 'inactive' })
                        }
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      >
                        <option value="active">Active (can sign in &amp; enter marks)</option>
                        <option value="inactive">Inactive (sign-in disabled)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Specialization</label>
                      <input
                        type="text"
                        required
                        value={facultyForm.specialization}
                        onChange={(e) => setFacultyForm({ ...facultyForm, specialization: e.target.value })}
                        className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                      />
                    </div>
                  </div>

                  {/* Assigned subjects summary */}
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#173B68]">
                      <BookOpen className="h-3.5 w-3.5 text-[#3778D5]" />
                      Assigned Subjects ({selectedFaculty.assignments.length})
                    </div>
                    {selectedFaculty.assignments.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No subjects assigned yet. Manage subject allocations from the Faculty tab.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#E2E8F0]">
                        {selectedFaculty.assignments.map((a) => (
                          <div key={a.id} className="py-1.5 flex items-center justify-between text-xs">
                            <span className="text-slate-800">
                              <span className="font-mono font-semibold text-[#173B68]">{a.subject_code}</span>{' '}
                              — {a.subject_name} (Sec {a.section})
                            </span>
                            <span className="text-slate-500 shrink-0 ml-2">
                              {a.semester_label} · {a.can_enter_external ? 'Int + Ext' : 'Int only'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-6 py-4 bg-[#F8FAFC] flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    All updates are validated and logged in the system audit trail.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!isDirty || saving}
                      onClick={() => setFacultyForm(toFacultyForm(selectedFaculty))}
                      className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                    <button
                      type="submit"
                      disabled={!isDirty || saving}
                      className="h-9 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Save Faculty Changes
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
