import { useState } from 'react';
import { Download, Printer, X, Loader2, ShieldCheck } from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { downloadMarksMemoPdf } from '../lib/pdfMemo';
import type { AuthSessionUser, PublishedSemesterResult } from '../types/campus';

interface MarksMemoModalProps {
  session: AuthSessionUser;
  result: PublishedSemesterResult;
  onClose: () => void;
}

export function MarksMemoModal({ session, result, onClose }: MarksMemoModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownload = async () => {
    setError(null);
    setDownloading(true);
    try {
      await downloadMarksMemoPdf(session, result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate PDF memo.');
    } finally {
      setDownloading(false);
    }
  };

  const decimals = session.institution.sgpa_rounding_decimals;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="w-full max-w-4xl bg-white rounded-xl shadow-2xl border border-[#E2E8F0] max-h-[92vh] flex flex-col overflow-hidden">
        {/* Action Bar */}
        <div className="px-6 py-3.5 bg-[#F5F7FA] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-medium text-[#173B68]">
            <ShieldCheck className="h-4 w-4 text-[#19A875]" />
            <span>Verified Official Digital Marks Memo · Ref {result.verification_code}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="h-9 px-3.5 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              aria-label="Close memo preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-[#FDECEC] text-xs text-[#991B1B] border border-[#DC4545]/25">
            {error}
          </div>
        )}

        {/* Printable Memo Sheet */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-slate-100/70">
          <div
            id="printable-memo"
            className="bg-white border-2 border-[#173B68] p-6 sm:p-8 shadow-sm max-w-[780px] mx-auto"
          >
            {/* Header */}
            <div className="flex items-center gap-4 pb-5 border-b-2 border-[#173B68]">
              <img
                src={ASSETS.crestLogo}
                alt="University crest"
                referrerPolicy="no-referrer"
                className="h-16 w-16 object-contain shrink-0"
              />
              <div className="flex-1 text-center pr-8">
                <h1 className="font-display font-bold text-lg sm:text-xl text-[#173B68] tracking-tight">
                  {session.institution.name}
                </h1>
                <p className="text-xs text-slate-600 mt-1">{session.institution.affiliation}</p>
                <p className="text-[11px] text-slate-500">{session.institution.address}</p>
              </div>
            </div>

            <div className="bg-[#173B68] text-white text-center py-2 px-4 mt-4 text-xs font-semibold tracking-wide">
              Official Statement of Marks · {result.examination_name}
            </div>

            {/* Metadata Grid */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 p-4 bg-[#F5F7FA] border border-[#DCE3EC] text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Student Name</span>
                <span className="font-semibold text-slate-900">{session.profile.full_name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Hall Ticket No.</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {session.student?.hall_ticket_number}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Roll Number</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {session.student?.roll_number}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Semester</span>
                <span className="font-semibold text-slate-900">{result.semester_label}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Department</span>
                <span className="font-semibold text-slate-900 text-right">{session.student?.department_name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Academic Year</span>
                <span className="font-semibold text-slate-900">{result.academic_year_label}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Published Date</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {new Date(result.published_at).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Verification No.</span>
                <span className="font-mono font-semibold text-[#173B68] tabular-nums">
                  {result.verification_code}
                </span>
              </div>
            </div>

            {/* Subject Table */}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-[#DCE3EC]">
                <thead>
                  <tr className="bg-[#3778D5] text-white">
                    <th className="py-2.5 px-2.5 text-left font-semibold border border-[#3778D5]">Code</th>
                    <th className="py-2.5 px-2.5 text-left font-semibold border border-[#3778D5]">Subject Name</th>
                    <th className="py-2.5 px-2 text-right font-semibold border border-[#3778D5]">Int</th>
                    <th className="py-2.5 px-2 text-right font-semibold border border-[#3778D5]">Ext</th>
                    <th className="py-2.5 px-2 text-right font-semibold border border-[#3778D5]">Total</th>
                    <th className="py-2.5 px-2 text-right font-semibold border border-[#3778D5]">Cr</th>
                    <th className="py-2.5 px-2 text-center font-semibold border border-[#3778D5]">Grade</th>
                    <th className="py-2.5 px-2 text-right font-semibold border border-[#3778D5]">GP</th>
                    <th className="py-2.5 px-2 text-center font-semibold border border-[#3778D5]">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.subjects.map((sub) => (
                    <tr
                      key={sub.subject_id}
                      className={sub.result_status === 'FAIL' ? 'bg-[#FDECEC]/60' : 'bg-white'}
                    >
                      <td className="py-2 px-2.5 font-mono font-medium text-[#173B68] border border-[#E2E8F0]">
                        {sub.subject_code}
                      </td>
                      <td className="py-2 px-2.5 text-slate-900 border border-[#E2E8F0]">{sub.subject_name}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums border border-[#E2E8F0]">
                        {sub.internal_marks}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums border border-[#E2E8F0]">
                        {sub.external_marks}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums border border-[#E2E8F0]">
                        {sub.total_marks}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums border border-[#E2E8F0]">
                        {sub.credits}
                      </td>
                      <td className="py-2 px-2 text-center font-semibold border border-[#E2E8F0]">
                        {sub.grade}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums border border-[#E2E8F0]">
                        {sub.grade_points}
                      </td>
                      <td
                        className={`py-2 px-2 text-center font-semibold border border-[#E2E8F0] ${
                          sub.result_status === 'PASS' ? 'text-[#19A875]' : 'text-[#DC4545]'
                        }`}
                      >
                        {sub.result_status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Summary Strip */}
            <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 border border-[#173B68] divide-y sm:divide-y-0 sm:divide-x divide-[#DCE3EC] bg-[#F5F7FA]">
              <div className="p-3 text-center">
                <p className="text-[11px] font-medium text-slate-500">Semester SGPA</p>
                <p className="font-mono font-bold text-lg text-[#173B68] mt-0.5 tabular-nums">
                  {result.sgpa.toFixed(decimals)}
                </p>
              </div>
              <div className="p-3 text-center">
                <p className="text-[11px] font-medium text-slate-500">Overall CGPA</p>
                <p className="font-mono font-bold text-lg text-[#173B68] mt-0.5 tabular-nums">
                  {result.cumulative_cgpa.toFixed(decimals)}
                </p>
              </div>
              <div className="p-3 text-center">
                <p className="text-[11px] font-medium text-slate-500">Credits Earned</p>
                <p className="font-mono font-bold text-lg text-[#173B68] mt-0.5 tabular-nums">
                  {result.earned_credits}/{result.total_credits}
                </p>
              </div>
              <div className="p-3 text-center">
                <p className="text-[11px] font-medium text-slate-500">Backlogs</p>
                <p className="font-mono font-bold text-lg text-[#173B68] mt-0.5 tabular-nums">
                  {result.backlog_count}
                </p>
              </div>
              <div className="p-3 text-center col-span-2 sm:col-span-1">
                <p className="text-[11px] font-medium text-slate-500">Result</p>
                <p
                  className={`font-display font-bold text-lg mt-0.5 ${
                    result.pass_status === 'PASS' ? 'text-[#19A875]' : 'text-[#DC4545]'
                  }`}
                >
                  {result.pass_status}
                </p>
              </div>
            </div>

            <div className="mt-8 pt-6 flex items-end justify-between gap-6 text-xs text-slate-600">
              <div>
                <p className="font-medium text-slate-800">Grading System</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{session.institution.grading_scale_name}</p>
                <p className="text-[11px] text-slate-500">Memo Ref: {result.verification_code}</p>
              </div>
              <div className="text-right">
                <div className="w-44 border-b border-slate-400 mb-1.5 ml-auto" />
                <p className="font-semibold text-[#173B68]">{session.institution.controller_name}</p>
                <p className="text-[11px] text-slate-500">Controller of Examinations</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
