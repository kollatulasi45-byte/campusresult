import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Download, ArrowRight, FileText, AlertCircle } from 'lucide-react';
import { Avatar } from './Avatar';
import type { AuthSessionUser, PublishedSemesterResult } from '../types/campus';
import type { NotificationItem } from './AppShell';

export interface StudentDashboardPayload {
  summary: {
    latest_sgpa: number;
    overall_cgpa: number;
    total_credits_earned: number;
    total_credits_attempted: number;
    backlog_subjects: number;
    pass_percentage: number;
    published_semesters_count: number;
  };
  latest_result: PublishedSemesterResult | null;
  published_results: PublishedSemesterResult[];
}

interface StudentDashboardProps {
  session: AuthSessionUser;
  data: StudentDashboardPayload | null;
  loading: boolean;
  error: string | null;
  notifications: NotificationItem[];
  onViewResults: () => void;
  onDownloadMemo: (result: PublishedSemesterResult) => void;
}

export function StudentDashboard({
  session,
  data,
  loading,
  error,
  notifications,
  onViewResults,
  onDownloadMemo,
}: StudentDashboardProps) {
  const decimals = session.institution.sgpa_rounding_decimals;

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-28 rounded-xl bg-white border border-[#E2E8F0]" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-24 rounded-xl bg-white border border-[#E2E8F0]" />
          ))}
        </div>
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-80 rounded-xl bg-white border border-[#E2E8F0]" />
          <div className="h-80 rounded-xl bg-white border border-[#E2E8F0]" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-xl border border-[#DC4545]/30 p-6 flex items-start gap-3 text-sm text-[#991B1B]">
        <AlertCircle className="h-5 w-5 shrink-0 text-[#DC4545]" />
        <div>
          <p className="font-semibold">Unable to load dashboard</p>
          <p className="mt-1 text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  const summary = data?.summary;
  const latest = data?.latest_result ?? null;
  const chartData = (data?.published_results ?? []).map((r) => ({
    semester: `Sem ${r.semester_number}`,
    SGPA: r.sgpa,
    CGPA: r.cumulative_cgpa,
  }));

  return (
    <div className="space-y-6">
      {/* Personalized Welcome Header */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <Avatar src={session.profile.avatar_url} name={session.profile.full_name} size="xl" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight truncate">
              Welcome back, {session.profile.full_name}
            </h1>
            <p className="text-sm text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-mono font-medium text-[#173B68] tabular-nums">
                {session.student?.roll_number}
              </span>
              <span aria-hidden="true">·</span>
              <span>{session.student?.department_code}</span>
              <span aria-hidden="true">·</span>
              <span>{session.student?.branch}</span>
              <span aria-hidden="true">·</span>
              <span>
                Year {session.student?.year} ({session.student?.current_semester_label})
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {latest && (
            <button
              type="button"
              onClick={() => onDownloadMemo(latest)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F5F7FA] text-[#173B68] text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Download Marks Memo
            </button>
          )}
          <button
            type="button"
            onClick={onViewResults}
            className="h-10 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            View Complete Results
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* 5 Summary KPI Cards */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <p className="text-xs font-medium text-slate-500">Latest SGPA</p>
          <p className="font-mono font-bold text-2xl sm:text-3xl text-[#173B68] mt-2 tabular-nums">
            {summary && summary.published_semesters_count > 0 ? summary.latest_sgpa.toFixed(decimals) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">
            {latest ? latest.semester_label : 'No published exam'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <p className="text-xs font-medium text-slate-500">Overall CGPA</p>
          <p className="font-mono font-bold text-2xl sm:text-3xl text-[#3778D5] mt-2 tabular-nums">
            {summary && summary.published_semesters_count > 0 ? summary.overall_cgpa.toFixed(decimals) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">
            Across {summary?.published_semesters_count ?? 0} published sem
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <p className="text-xs font-medium text-slate-500">Total Credits Earned</p>
          <p className="font-mono font-bold text-2xl sm:text-3xl text-[#173B68] mt-2 tabular-nums">
            {summary?.total_credits_earned ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5 tabular-nums">
            Of {summary?.total_credits_attempted ?? 0} attempted
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <p className="text-xs font-medium text-slate-500">Backlog Subjects</p>
          <p
            className={`font-mono font-bold text-2xl sm:text-3xl mt-2 tabular-nums ${
              (summary?.backlog_subjects ?? 0) > 0 ? 'text-[#DC4545]' : 'text-[#19A875]'
            }`}
          >
            {summary?.backlog_subjects ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">
            {(summary?.backlog_subjects ?? 0) > 0 ? 'Action required' : 'Clear academic standing'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 col-span-2 md:col-span-1">
          <p className="text-xs font-medium text-slate-500">Pass Percentage</p>
          <p className="font-mono font-bold text-2xl sm:text-3xl text-[#19A875] mt-2 tabular-nums">
            {summary && summary.published_semesters_count > 0 ? `${summary.pass_percentage.toFixed(1)}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Published subjects passed</p>
        </div>
      </section>

      {/* Semester Trend Chart + Recent Notifications */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display font-bold text-base text-[#173B68]">Semester-wise Performance</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Official SGPA and cumulative CGPA progression (10-point scale)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#3778D5]" /> SGPA
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#173B68]" /> CGPA
              </span>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-sm text-slate-500">
              <FileText className="h-8 w-8 text-slate-300 mb-2" />
              <p>Published semester performance will appear here.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="sgpaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3778D5" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#3778D5" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="semester" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="SGPA" stroke="#3778D5" strokeWidth={2.5} fill="url(#sgpaFill)" activeDot={{ r: 5 }} />
                  <Area type="monotone" dataKey="CGPA" stroke="#173B68" strokeWidth={2} strokeDasharray="4 4" fill="transparent" activeDot={{ r: 4 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col">
          <div className="mb-4">
            <h2 className="font-display font-bold text-base text-[#173B68]">Recent Notifications</h2>
            <p className="text-xs text-slate-500 mt-0.5">Results, memos, and exam updates</p>
          </div>
          <div className="flex-1 divide-y divide-[#EEF2F6]">
            {notifications.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No recent notifications.</p>
            ) : (
              notifications.slice(0, 4).map((item) => (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <p className={`text-sm leading-snug ${item.is_read ? 'text-slate-700 font-medium' : 'text-[#173B68] font-semibold'}`}>
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{item.message}</p>
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    {new Date(item.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Latest Examination Results Table */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#173B68]">
              {latest ? `Latest Results — ${latest.examination_name}` : 'Latest Examination Results'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {latest
                ? `${latest.academic_year_label} · Published ${new Date(latest.published_at).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })} · Verification ${latest.verification_code}`
                : 'Only officially published results are displayed.'}
            </p>
          </div>
          {latest && (
            <button
              type="button"
              onClick={onViewResults}
              className="text-xs font-semibold text-[#3778D5] hover:text-[#173B68] cursor-pointer"
            >
              Open full marksheet
            </button>
          )}
        </div>

        {!latest ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No officially published results are available yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-6 text-left">Code</th>
                  <th className="py-3 px-4 text-left">Subject Name</th>
                  <th className="py-3 px-4 text-right">Internal</th>
                  <th className="py-3 px-4 text-right">External</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Credits</th>
                  <th className="py-3 px-4 text-center">Grade</th>
                  <th className="py-3 px-6 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {latest.subjects.map((sub) => (
                  <tr
                    key={sub.subject_id}
                    className={
                      sub.result_status === 'FAIL'
                        ? 'bg-[#FDECEC]/60 hover:bg-[#FDECEC]'
                        : 'hover:bg-[#F8FAFC]'
                    }
                  >
                    <td className="py-3 px-6 font-mono text-xs font-semibold text-[#173B68] whitespace-nowrap">
                      {sub.subject_code}
                    </td>
                    <td className="py-3 px-4 text-slate-800">{sub.subject_name}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      {sub.internal_marks}/{sub.internal_max}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      {sub.external_marks}/{sub.external_max}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {sub.total_marks}/{sub.max_marks}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      {sub.credits}
                    </td>
                    <td className="py-3 px-4 text-center font-semibold text-[#173B68]">{sub.grade}</td>
                    <td
                      className={`py-3 px-6 text-center text-xs font-bold ${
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
        )}
      </section>
    </div>
  );
}
