import { useMemo, useState, type FormEvent } from 'react';
import {
  Search,
  Download,
  FileWarning,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AcademicYear,
  AuthSessionUser,
  ComputedSubjectResult,
  PublishedSemesterResult,
} from '../types/campus';

interface StudentResultsPageProps {
  session: AuthSessionUser;
  results: PublishedSemesterResult[];
  academicYears: AcademicYear[];
  correctionRequests: Array<{
    id: string;
    subject_code: string;
    subject_name: string;
    examination_name: string;
    status: string;
    reason: string;
    admin_notes: string;
    created_at: string;
  }>;
  onDownloadMemo: (result: PublishedSemesterResult) => void;
  onRefresh: () => void;
}

export function StudentResultsPage({
  session,
  results,
  academicYears,
  correctionRequests,
  onDownloadMemo,
  onRefresh,
}: StudentResultsPageProps) {
  const [selectedYearId, setSelectedYearId] = useState<string>('all');
  const [selectedExamId, setSelectedExamId] = useState<string>(
    results.length > 0 ? results[results.length - 1].examination_id : ''
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'PASS' | 'FAIL'>('all');
  const [query, setQuery] = useState('');
  const [detailSubject, setDetailSubject] = useState<ComputedSubjectResult | null>(null);
  const [revalSubject, setRevalSubject] = useState<ComputedSubjectResult | null>(null);
  const [revalReason, setRevalReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const filteredExams = useMemo(() => {
    if (selectedYearId === 'all') return results;
    return results.filter((r) => r.academic_year_id === selectedYearId);
  }, [results, selectedYearId]);

  const activeResult = useMemo(() => {
    return (
      filteredExams.find((r) => r.examination_id === selectedExamId) ||
      filteredExams[filteredExams.length - 1] ||
      null
    );
  }, [filteredExams, selectedExamId]);

  const filteredSubjects = useMemo(() => {
    if (!activeResult) return [];
    return activeResult.subjects.filter((sub) => {
      if (statusFilter !== 'all' && sub.result_status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          sub.subject_code.toLowerCase().includes(q) ||
          sub.subject_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeResult, statusFilter, query]);

  const decimals = session.institution.sgpa_rounding_decimals;

  const handleSubmitReval = async (e: FormEvent) => {
    e.preventDefault();
    if (!revalSubject || !activeResult) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/student/corrections', {
        method: 'POST',
        body: JSON.stringify({
          subject_id: revalSubject.subject_id,
          examination_id: activeResult.examination_id,
          reason: revalReason.trim(),
        }),
      });
      setFeedback({ type: 'success', text: `Revaluation request submitted for ${revalSubject.subject_code}.` });
      setRevalSubject(null);
      setRevalReason('');
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Request failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (results.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center">
        <h1 className="font-display text-xl font-bold text-[#173B68]">No Published Results Yet</h1>
        <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
          Only officially verified and published examination results are displayed here. Draft or under-review marks
          are kept private until released by the Examination Office.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight">
            Examination Results
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Official published marksheets only · {session.student?.roll_number} · {session.student?.department_name}
          </p>
        </div>
        {activeResult && (
          <button
            type="button"
            onClick={() => onDownloadMemo(activeResult)}
            className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            View &amp; Download Marks Memo
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 p-3.5 rounded-lg text-sm border ${
            feedback.type === 'success'
              ? 'bg-[#E8F7F1] border-[#19A875]/30 text-[#0F5132]'
              : 'bg-[#FDECEC] border-[#DC4545]/25 text-[#991B1B]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#19A875]" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC4545]" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        <div className="lg:col-span-3">
          <label className="block text-xs font-medium text-slate-600 mb-1">Academic Year</label>
          <select
            value={selectedYearId}
            onChange={(e) => {
              setSelectedYearId(e.target.value);
              const next = results.filter((r) => e.target.value === 'all' || r.academic_year_id === e.target.value);
              if (next.length > 0) setSelectedExamId(next[next.length - 1].examination_id);
            }}
            className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
          >
            <option value="all">All academic years</option>
            {academicYears.map((ay) => (
              <option key={ay.id} value={ay.id}>
                {ay.label}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-4">
          <label className="block text-xs font-medium text-slate-600 mb-1">Semester &amp; Examination</label>
          <select
            value={activeResult?.examination_id || ''}
            onChange={(e) => setSelectedExamId(e.target.value)}
            className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
          >
            {filteredExams.map((r) => (
              <option key={r.examination_id} value={r.examination_id}>
                {r.semester_label} — {r.examination_name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-xs font-medium text-slate-600 mb-1">Result Filter</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'PASS' | 'FAIL')}
            className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
          >
            <option value="all">All subjects</option>
            <option value="PASS">PASS only</option>
            <option value="FAIL">FAIL / Backlogs</option>
          </select>
        </div>

        <div className="lg:col-span-3">
          <label className="block text-xs font-medium text-slate-600 mb-1">Search Subject</label>
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Code or subject name"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
            />
          </div>
        </div>
      </div>

      {/* Marksheet Table */}
      {activeResult && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-base text-[#173B68]">
                {activeResult.semester_label} — {activeResult.examination_name}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {activeResult.academic_year_label} · Ref {activeResult.verification_code} · Published{' '}
                {new Date(activeResult.published_at).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </p>
            </div>
            <div className="flex items-center gap-5 text-xs">
              <div>
                <span className="text-slate-500">SGPA</span>{' '}
                <span className="font-mono font-bold text-sm text-[#173B68] tabular-nums">
                  {activeResult.sgpa.toFixed(decimals)}
                </span>
              </div>
              <div>
                <span className="text-slate-500">CGPA</span>{' '}
                <span className="font-mono font-bold text-sm text-[#3778D5] tabular-nums">
                  {activeResult.cumulative_cgpa.toFixed(decimals)}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Credits</span>{' '}
                <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                  {activeResult.earned_credits}/{activeResult.total_credits}
                </span>
              </div>
              <div
                className={`font-bold text-sm ${
                  activeResult.pass_status === 'PASS' ? 'text-[#19A875]' : 'text-[#DC4545]'
                }`}
              >
                {activeResult.pass_status}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5 text-left">Subject Code</th>
                  <th className="py-3 px-4 text-left">Subject Name</th>
                  <th className="py-3 px-3 text-right">Internal</th>
                  <th className="py-3 px-3 text-right">External</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-3 text-right">Credits</th>
                  <th className="py-3 px-3 text-center">Grade</th>
                  <th className="py-3 px-3 text-right">Grade Pts</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {filteredSubjects.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-sm text-slate-500">
                      No subjects match your current filter.
                    </td>
                  </tr>
                ) : (
                  filteredSubjects.map((sub) => (
                    <tr
                      key={sub.subject_id}
                      className={
                        sub.result_status === 'FAIL'
                          ? 'bg-[#FDECEC]/65 hover:bg-[#FDECEC]'
                          : 'hover:bg-[#F8FAFC]'
                      }
                    >
                      <td className="py-3 px-5 font-mono text-xs font-semibold text-[#173B68] whitespace-nowrap">
                        {sub.subject_code}
                      </td>
                      <td className="py-3 px-4 text-slate-900">
                        <p className="font-medium">{sub.subject_name}</p>
                        {sub.result_status === 'FAIL' && sub.remarks && (
                          <p className="text-[11px] text-[#DC4545] mt-0.5">{sub.remarks}</p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        {sub.internal_marks}/{sub.internal_max}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        {sub.external_marks}/{sub.external_max}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {sub.total_marks}/{sub.max_marks}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">{sub.credits}</td>
                      <td className="py-3 px-3 text-center font-semibold text-[#173B68]">{sub.grade}</td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">{sub.grade_points}</td>
                      <td
                        className={`py-3 px-3 text-center text-xs font-bold ${
                          sub.result_status === 'PASS' ? 'text-[#19A875]' : 'text-[#DC4545]'
                        }`}
                      >
                        {sub.result_status}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailSubject(sub)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#3778D5] hover:text-[#173B68] mr-3 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRevalSubject(sub);
                            setRevalReason('');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#173B68] cursor-pointer"
                        >
                          <FileWarning className="h-3.5 w-3.5" />
                          Reval
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#F5F7FA] border-t border-[#E2E8F0] text-xs font-semibold text-[#173B68]">
                  <td colSpan={5} className="py-3 px-5">
                    Semester Summary ({activeResult.subjects.length} subjects · {activeResult.percentage.toFixed(1)}% aggregate)
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {activeResult.earned_credits}/{activeResult.total_credits}
                  </td>
                  <td colSpan={2} className="py-3 px-3 text-right font-mono tabular-nums">
                    SGPA: {activeResult.sgpa.toFixed(decimals)}
                  </td>
                  <td
                    colSpan={2}
                    className={`py-3 px-5 text-center ${
                      activeResult.pass_status === 'PASS' ? 'text-[#19A875]' : 'text-[#DC4545]'
                    }`}
                  >
                    {activeResult.pass_status}
                    {activeResult.backlog_count > 0 ? ` (${activeResult.backlog_count} backlog)` : ''}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Revaluation Request History */}
      {correctionRequests.length > 0 && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8F0]">
            <h2 className="font-display font-bold text-base text-[#173B68]">
              Revaluation &amp; Correction Requests
            </h2>
          </div>
          <div className="divide-y divide-[#EEF2F6]">
            {correctionRequests.map((req) => (
              <div key={req.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#173B68]">
                    {req.subject_code} — {req.subject_name}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">{req.reason}</p>
                  {req.admin_notes && (
                    <p className="text-xs text-slate-500 mt-1">Office remarks: {req.admin_notes}</p>
                  )}
                </div>
                <div className="text-left sm:text-right shrink-0">
                  <p
                    className={`text-xs font-bold uppercase ${
                      req.status === 'approved'
                        ? 'text-[#19A875]'
                        : req.status === 'rejected'
                        ? 'text-[#DC4545]'
                        : 'text-[#F59E0B]'
                    }`}
                  >
                    {req.status}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {new Date(req.created_at).toLocaleDateString('en-IN')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subject Detail Modal */}
      {detailSubject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-md bg-white rounded-xl border border-[#E2E8F0] shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <div>
                <p className="font-mono text-xs font-semibold text-[#3778D5]">{detailSubject.subject_code}</p>
                <h3 className="font-display font-bold text-base text-[#173B68]">{detailSubject.subject_name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailSubject(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-sm">
              {[
                ['Subject Type', detailSubject.subject_type.toUpperCase()],
                ['Credits', `${detailSubject.credits}`],
                ['Internal Marks', `${detailSubject.internal_marks} / ${detailSubject.internal_max} (Min ${detailSubject.pass_internal_min})`],
                ['External Marks', `${detailSubject.external_marks} / ${detailSubject.external_max} (Min ${detailSubject.pass_external_min})`],
                ['Total Marks', `${detailSubject.total_marks} / ${detailSubject.max_marks} (${detailSubject.percentage}%)`],
                ['Minimum Total to Pass', `${detailSubject.pass_total_min}`],
                ['Grade', `${detailSubject.grade} — ${detailSubject.grade_label}`],
                ['Grade Points', `${detailSubject.grade_points}`],
                ['Credit Points (Cr × GP)', `${(detailSubject.credits * detailSubject.grade_points).toFixed(2)}`],
                ['Result Status', detailSubject.result_status],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between border-b border-[#F1F5F9] pb-2 last:border-none last:pb-0">
                  <span className="text-slate-500 text-xs">{label}</span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      label === 'Result Status'
                        ? detailSubject.result_status === 'PASS'
                          ? 'text-[#19A875]'
                          : 'text-[#DC4545]'
                        : 'text-slate-900'
                    }`}
                  >
                    {value}
                  </span>
                </div>
              ))}
              {detailSubject.remarks && (
                <div className="pt-2 text-xs text-slate-600 bg-[#F5F7FA] p-3 rounded-lg">
                  <span className="font-semibold text-slate-800">Remarks: </span>
                  {detailSubject.remarks}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Revaluation Request Modal */}
      {revalSubject && activeResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-md bg-white rounded-xl border border-[#E2E8F0] shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#173B68]">Request Revaluation</h3>
              <button
                type="button"
                onClick={() => setRevalSubject(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitReval} className="p-6 space-y-4">
              <div className="text-xs text-slate-600 bg-[#F5F7FA] p-3 rounded-lg">
                <p className="font-semibold text-[#173B68]">
                  {revalSubject.subject_code} — {revalSubject.subject_name}
                </p>
                <p className="mt-1 font-mono tabular-nums">
                  Current: Internal {revalSubject.internal_marks}, External {revalSubject.external_marks}, Total{' '}
                  {revalSubject.total_marks} ({revalSubject.grade})
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Reason for Revaluation / Correction
                </label>
                <textarea
                  value={revalReason}
                  onChange={(e) => setRevalReason(e.target.value)}
                  required
                  minLength={10}
                  rows={4}
                  placeholder="Describe the section or question you would like reviewed..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevalSubject(null)}
                  className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
