import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Search,
  Save,
  Send,
  Upload,
  Download,
  History,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import type {
  AuditLog,
  AuthSessionUser,
  Examination,
  FacultySubjectAssignment,
  MarkRecord,
  Subject,
} from '../types/campus';

interface AssignmentSummary extends FacultySubjectAssignment {
  subject: Subject;
  department_name: string;
  department_code: string;
  semester_label: string;
  academic_year_label: string;
  examination: Examination | null;
  total_students: number;
  draft_count: number;
  submitted_count: number;
  approved_count: number;
  published_count: number;
  rejected_count: number;
  missing_count: number;
  submission_status: 'draft' | 'submitted' | 'approved' | 'published' | 'rejected' | 'not_started';
}

interface RosterRow {
  student_id: string;
  roll_number: string;
  hall_ticket_number: string;
  full_name: string;
  section: string;
  mark: MarkRecord;
}

interface FacultyDashboardProps {
  session: AuthSessionUser;
  activeTab: 'overview' | 'marks' | 'audit';
  onTabChange: (tab: 'overview' | 'marks' | 'audit') => void;
}

const STATUS_STYLE: Record<string, { label: string; color: string }> = {
  not_started: { label: 'Not Started', color: 'text-slate-500' },
  draft: { label: 'Draft', color: 'text-[#F59E0B]' },
  submitted: { label: 'Submitted for Review', color: 'text-[#3778D5]' },
  approved: { label: 'Approved', color: 'text-[#19A875]' },
  published: { label: 'Published', color: 'text-[#19A875]' },
  rejected: { label: 'Returned for Revision', color: 'text-[#DC4545]' },
};

export function FacultyDashboard({ session, activeTab, onTabChange }: FacultyDashboardProps) {
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [activeSubject, setActiveSubject] = useState<Subject | null>(null);
  const [activeExam, setActiveExam] = useState<Examination | null>(null);
  const [activeAssignment, setActiveAssignment] = useState<FacultySubjectAssignment | null>(null);
  const [edits, setEdits] = useState<Record<string, { internal: string; external: string; remarks: string }>>({});
  const [search, setSearch] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; text: string; list?: string[] } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ assignments: AssignmentSummary[] }>('/api/faculty/dashboard');
      setAssignments(data.assignments);
      if (data.assignments.length > 0 && !selectedId) {
        setSelectedId(data.assignments[0].id);
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load faculty assignments.' });
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const loadRoster = useCallback(async (assignmentId: string) => {
    if (!assignmentId) return;
    setRosterLoading(true);
    try {
      const data = await apiFetch<{
        assignment: FacultySubjectAssignment;
        subject: Subject;
        examination: Examination;
        roster: RosterRow[];
      }>(`/api/faculty/assignments/${assignmentId}/roster`);
      setActiveAssignment(data.assignment);
      setActiveSubject(data.subject);
      setActiveExam(data.examination);
      setRoster(data.roster);
      const initial: Record<string, { internal: string; external: string; remarks: string }> = {};
      for (const r of data.roster) {
        initial[r.student_id] = {
          internal: r.mark.internal_marks !== null ? String(r.mark.internal_marks) : '',
          external: r.mark.external_marks !== null ? String(r.mark.external_marks) : '',
          remarks: r.mark.remarks || '',
        };
      }
      setEdits(initial);
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not load class roster.' });
    } finally {
      setRosterLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const data = await apiFetch<{ logs: AuditLog[] }>('/api/faculty/audit');
      setAuditLogs(data.logs);
    } catch {
      // Silent audit list failure handled softly
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (selectedId) {
      void loadRoster(selectedId);
    }
  }, [selectedId, loadRoster]);

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadAudit();
    }
  }, [activeTab, loadAudit]);

  const filteredRoster = useMemo(() => {
    if (!search.trim()) return roster;
    const q = search.toLowerCase();
    return roster.filter(
      (r) =>
        r.roll_number.toLowerCase().includes(q) ||
        r.hall_ticket_number.toLowerCase().includes(q) ||
        r.full_name.toLowerCase().includes(q)
    );
  }, [roster, search]);

  // Real-time validation diagnostics for current marks grid
  const validationIssues = useMemo(() => {
    if (!activeSubject || !activeAssignment) return [];
    const issues: string[] = [];
    for (const row of roster) {
      const e = edits[row.student_id];
      if (!e) continue;
      if (e.internal === '') {
        issues.push(`${row.roll_number}: Missing internal marks`);
      } else {
        const n = Number(e.internal);
        if (!Number.isFinite(n) || n < 0 || n > activeSubject.internal_max) {
          issues.push(`${row.roll_number}: Internal ${e.internal} outside 0–${activeSubject.internal_max}`);
        }
      }
      if (activeAssignment.can_enter_external) {
        if (e.external === '') {
          issues.push(`${row.roll_number}: Missing external marks`);
        } else {
          const n = Number(e.external);
          if (!Number.isFinite(n) || n < 0 || n > activeSubject.external_max) {
            issues.push(`${row.roll_number}: External ${e.external} outside 0–${activeSubject.external_max}`);
          }
        }
      }
    }
    return issues;
  }, [roster, edits, activeSubject, activeAssignment]);

  const isLocked =
    activeExam?.status === 'published' ||
    (roster.length > 0 && roster.every((r) => r.mark.status === 'approved' || r.mark.status === 'published'));

  const handleSaveDraft = async () => {
    if (!activeAssignment || !activeSubject) return;
    setFeedback(null);
    setSaving(true);
    try {
      const entries = roster.map((r) => {
        const e = edits[r.student_id];
        return {
          student_id: r.student_id,
          internal_marks: e.internal === '' ? null : Number(e.internal),
          ...(activeAssignment.can_enter_external
            ? { external_marks: e.external === '' ? null : Number(e.external) }
            : {}),
          remarks: e.remarks,
        };
      });
      const res = await apiFetch<{ message: string; warnings: string[] }>('/api/faculty/marks', {
        method: 'PUT',
        body: JSON.stringify({ assignment_id: activeAssignment.id, entries }),
      });
      setFeedback({
        type: res.warnings.length > 0 ? 'warning' : 'success',
        text: res.message,
        list: res.warnings.length > 0 ? res.warnings : undefined,
      });
      await loadRoster(activeAssignment.id);
      await loadDashboard();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitForApproval = async () => {
    if (!activeAssignment) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      // Save draft first so any pending edits are persisted before submitting
      const entries = roster.map((r) => {
        const e = edits[r.student_id];
        return {
          student_id: r.student_id,
          internal_marks: e.internal === '' ? null : Number(e.internal),
          ...(activeAssignment.can_enter_external
            ? { external_marks: e.external === '' ? null : Number(e.external) }
            : {}),
          remarks: e.remarks,
        };
      });
      await apiFetch('/api/faculty/marks', {
        method: 'PUT',
        body: JSON.stringify({ assignment_id: activeAssignment.id, entries }),
      });
      const res = await apiFetch<{ message: string }>(
        `/api/faculty/assignments/${activeAssignment.id}/submit`,
        { method: 'POST' }
      );
      setFeedback({ type: 'success', text: res.message });
      await loadRoster(activeAssignment.id);
      await loadDashboard();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Submission failed.';
      const extra =
        err && typeof err === 'object' && 'data' in err
          ? (err.data as { missing?: string[] })?.missing
          : undefined;
      setFeedback({ type: 'error', text: msg, list: extra });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadTemplate = () => {
    if (!activeSubject) return;
    const rows = roster.map((r) => ({
      roll_number: r.roll_number,
      student_name: r.full_name,
      internal_marks: edits[r.student_id]?.internal ?? '',
      external_marks: activeAssignment?.can_enter_external ? edits[r.student_id]?.external ?? '' : '',
      remarks: edits[r.student_id]?.remarks ?? '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Marks');
    XLSX.writeFile(wb, `${activeSubject.code}_Marks_Template.xlsx`);
  };

  const handleBulkUpload = async (file: File) => {
    if (!activeAssignment) return;
    setFeedback(null);
    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

      const mapped = rawRows
        .map((r) => ({
          roll_number: String(
            r.roll_number ?? r['Roll Number'] ?? r['Roll No'] ?? r.student_id ?? ''
          ).trim(),
          internal_marks: r.internal_marks ?? r['Internal'] ?? r['Internal Marks'] ?? '',
          external_marks: r.external_marks ?? r['External'] ?? r['External Marks'] ?? '',
          remarks: String(r.remarks ?? r['Remarks'] ?? ''),
        }))
        .filter((r) => r.roll_number.length > 0);

      if (mapped.length === 0) {
        setFeedback({ type: 'error', text: 'No valid rows found in file. Ensure a "roll_number" column exists.' });
        return;
      }

      const res = await apiFetch<{ processed: number; errors: string[] }>('/api/faculty/marks/bulk', {
        method: 'POST',
        body: JSON.stringify({ assignment_id: activeAssignment.id, rows: mapped }),
      });
      setFeedback({
        type: res.errors.length > 0 ? 'warning' : 'success',
        text: `Bulk upload processed ${res.processed} student record(s).`,
        list: res.errors.length > 0 ? res.errors : undefined,
      });
      await loadRoster(activeAssignment.id);
      await loadDashboard();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to parse uploaded file.' });
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-xl bg-white border border-[#E2E8F0]" />
        <div className="h-72 rounded-xl bg-white border border-[#E2E8F0]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Faculty Profile Header */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <Avatar src={session.profile.avatar_url} name={session.profile.full_name} size="xl" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight truncate">
              {session.profile.full_name}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2">
              <span className="font-mono font-medium text-[#173B68]">{session.faculty?.employee_code}</span>
              <span aria-hidden="true">·</span>
              <span>{session.faculty?.designation}</span>
              <span aria-hidden="true">·</span>
              <span>{session.faculty?.department_name}</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {assignments.length} assigned subject(s) · Specialization: {session.faculty?.specialization}
            </p>
          </div>
        </div>

        {/* Workspace Tab Switcher */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F1F5F9] self-start md:self-center shrink-0">
          {([
            ['overview', 'Assigned Subjects'],
            ['marks', 'Marks Entry'],
            ['audit', 'Audit History'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === id
                  ? 'bg-white text-[#173B68] shadow-sm'
                  : 'text-slate-600 hover:text-[#173B68]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 p-4 rounded-xl text-sm border ${
            feedback.type === 'success'
              ? 'bg-[#E8F7F1] border-[#19A875]/30 text-[#0F5132]'
              : feedback.type === 'warning'
              ? 'bg-[#FEF5E6] border-[#F59E0B]/40 text-[#92400E]'
              : 'bg-[#FDECEC] border-[#DC4545]/25 text-[#991B1B]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#19A875]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-medium">{feedback.text}</p>
              {feedback.list && feedback.list.length > 0 && (
                <ul className="mt-1.5 list-disc list-inside text-xs space-y-0.5">
                  {feedback.list.slice(0, 8).map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ASSIGNED SUBJECTS TAB */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {assignments.length === 0 ? (
            <div className="col-span-full bg-white rounded-xl border border-[#E2E8F0] p-10 text-center text-sm text-slate-500">
              No subjects have been assigned to your account yet. Contact the Examination Office.
            </div>
          ) : (
            assignments.map((a) => {
              const st = STATUS_STYLE[a.submission_status] || STATUS_STYLE.draft;
              return (
                <div
                  key={a.id}
                  className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex flex-col justify-between gap-4 hover:border-[#3778D5]/60 transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[#3778D5]">{a.subject.code}</span>
                      <span className={`font-semibold ${st.color}`}>{st.label}</span>
                    </div>
                    <h2 className="font-display font-bold text-base text-[#173B68] mt-2 leading-snug">
                      {a.subject.name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      {a.department_code} · Section {a.section} · {a.semester_label}
                    </p>
                    <div className="mt-4 pt-3 border-t border-[#EEF2F6] grid grid-cols-2 gap-y-2 text-xs">
                      <div>
                        <span className="text-slate-500">Students:</span>{' '}
                        <span className="font-mono font-semibold text-slate-800 tabular-nums">{a.total_students}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Missing:</span>{' '}
                        <span className={`font-mono font-semibold tabular-nums ${a.missing_count > 0 ? 'text-[#F59E0B]' : 'text-[#19A875]'}`}>
                          {a.missing_count}
                        </span>
                      </div>
                      <div className="col-span-2 text-slate-500">
                        Permissions: Internal {a.can_enter_internal ? 'Yes' : 'No'} · External{' '}
                        {a.can_enter_external ? 'Yes' : 'Admin Only'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(a.id);
                      onTabChange('marks');
                    }}
                    className="h-9 px-3.5 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Open Marks Entry
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* MARKS ENTRY TAB */}
      {activeTab === 'marks' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex flex-col sm:flex-row gap-3 flex-1">
              <div className="sm:w-80">
                <label className="block text-xs font-medium text-slate-600 mb-1">Assigned Subject &amp; Class</label>
                <select
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                >
                  {assignments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.subject.code} — {a.subject.name} (Sec {a.section})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-1 max-w-xs">
                <label className="block text-xs font-medium text-slate-600 mb-1">Search Student</label>
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Roll no, hall ticket, name"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleBulkUpload(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Template
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => fileInputRef.current?.click()}
                className="h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Bulk CSV / Excel
              </button>
              <button
                type="button"
                disabled={isLocked || saving}
                onClick={handleSaveDraft}
                className="h-10 px-4 rounded-lg bg-[#3778D5] hover:bg-[#2862B8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save Draft
              </button>
              <button
                type="button"
                disabled={isLocked || submitting}
                onClick={handleSubmitForApproval}
                className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Submit for Approval
              </button>
            </div>
          </div>

          {!activeAssignment?.can_enter_external && (
            <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#EBF3FD] border border-[#3778D5]/25 text-xs text-[#173B68]">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              External marks entry for {activeSubject?.code} is restricted to Examination Office administrators. You can enter internal marks.
            </div>
          )}

          {validationIssues.length > 0 && !isLocked && (
            <div className="px-4 py-3 rounded-lg bg-[#FEF5E6] border border-[#F59E0B]/35 text-xs text-[#92400E]">
              <p className="font-semibold">Validation warnings ({validationIssues.length}):</p>
              <p className="mt-0.5">{validationIssues.slice(0, 4).join(' · ')}{validationIssues.length > 4 ? ` · +${validationIssues.length - 4} more` : ''}</p>
            </div>
          )}

          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            {rosterLoading ? (
              <div className="p-12 text-center text-sm text-slate-500">Loading student roster...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                      <th className="py-3 px-5 text-left">Student ID</th>
                      <th className="py-3 px-4 text-left">Student Name</th>
                      <th className="py-3 px-4 text-right">
                        Internal (Max {activeSubject?.internal_max ?? 40})
                      </th>
                      <th className="py-3 px-4 text-right">
                        External (Max {activeSubject?.external_max ?? 60})
                      </th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-left">Remarks</th>
                      <th className="py-3 px-5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F6]">
                    {filteredRoster.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                          No students found matching your search.
                        </td>
                      </tr>
                    ) : (
                      filteredRoster.map((row) => {
                        const edit = edits[row.student_id] || { internal: '', external: '', remarks: '' };
                        const intNum = edit.internal === '' ? null : Number(edit.internal);
                        const extNum = edit.external === '' ? null : Number(edit.external);
                        const intInvalid =
                          intNum !== null &&
                          activeSubject &&
                          (!Number.isFinite(intNum) || intNum < 0 || intNum > activeSubject.internal_max);
                        const extInvalid =
                          extNum !== null &&
                          activeSubject &&
                          (!Number.isFinite(extNum) || extNum < 0 || extNum > activeSubject.external_max);
                        const total =
                          intNum !== null && extNum !== null && !intInvalid && !extInvalid
                            ? intNum + extNum
                            : null;
                        const rowLocked = isLocked || row.mark.status === 'approved' || row.mark.status === 'published';

                        return (
                          <tr key={row.student_id} className="hover:bg-[#F8FAFC]">
                            <td className="py-2.5 px-5 font-mono text-xs font-semibold text-[#173B68] whitespace-nowrap">
                              {row.roll_number}
                            </td>
                            <td className="py-2.5 px-4 text-slate-900">{row.full_name}</td>
                            <td className="py-2.5 px-4 text-right">
                              <input
                                type="number"
                                min={0}
                                max={activeSubject?.internal_max ?? 40}
                                disabled={rowLocked}
                                value={edit.internal}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [row.student_id]: { ...edit, internal: e.target.value },
                                  }))
                                }
                                placeholder="—"
                                className={`w-24 h-9 px-2.5 text-right font-mono text-xs tabular-nums rounded-md border focus:outline-none ${
                                  intInvalid
                                    ? 'border-[#DC4545] bg-[#FDECEC] text-[#991B1B]'
                                    : 'border-[#CBD5E1] focus:border-[#3778D5]'
                                } disabled:bg-slate-50 disabled:text-slate-500`}
                              />
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <input
                                type="number"
                                min={0}
                                max={activeSubject?.external_max ?? 60}
                                disabled={rowLocked || !activeAssignment?.can_enter_external}
                                value={edit.external}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [row.student_id]: { ...edit, external: e.target.value },
                                  }))
                                }
                                placeholder={activeAssignment?.can_enter_external ? '—' : 'Locked'}
                                className={`w-24 h-9 px-2.5 text-right font-mono text-xs tabular-nums rounded-md border focus:outline-none ${
                                  extInvalid
                                    ? 'border-[#DC4545] bg-[#FDECEC] text-[#991B1B]'
                                    : 'border-[#CBD5E1] focus:border-[#3778D5]'
                                } disabled:bg-slate-50 disabled:text-slate-400`}
                              />
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                              {total !== null ? total : '—'}
                            </td>
                            <td className="py-2.5 px-4">
                              <input
                                type="text"
                                disabled={rowLocked}
                                value={edit.remarks}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [row.student_id]: { ...edit, remarks: e.target.value },
                                  }))
                                }
                                placeholder="Optional note"
                                className="w-full min-w-[140px] h-9 px-2.5 text-xs rounded-md border border-[#E2E8F0] focus:border-[#3778D5] focus:outline-none disabled:bg-slate-50"
                              />
                            </td>
                            <td className={`py-2.5 px-5 text-center text-xs font-semibold whitespace-nowrap ${STATUS_STYLE[row.mark.status]?.color || 'text-slate-500'}`}>
                              {STATUS_STYLE[row.mark.status]?.label || row.mark.status}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* AUDIT HISTORY TAB */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center gap-2">
            <History className="h-4 w-4 text-[#173B68]" />
            <h2 className="font-display font-bold text-base text-[#173B68]">Marks Change Audit History</h2>
          </div>
          <div className="divide-y divide-[#EEF2F6]">
            {auditLogs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">No marks audit events recorded yet.</div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{log.details}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {log.action.replace(/_/g, ' ')} · By {log.actor_name}
                    </p>
                  </div>
                  <p className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                    {new Date(log.created_at).toLocaleString('en-IN')}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
