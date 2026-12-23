import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import type { Department, Semester } from '../types/campus';

export interface AdminAnalyticsData {
  departmentPass: Array<{
    department_id: string;
    department: string;
    name: string;
    total: number;
    passed: number;
    passPercentage: number;
    avgSgpa: number;
  }>;
  semesterPass: Array<{
    semester_id: string;
    semester: string;
    label: string;
    total: number;
    passed: number;
    passPercentage: number;
    avgSgpa: number;
  }>;
  subjectPerformance: Array<{
    code: string;
    name: string;
    students: number;
    avgScore: number;
    passRate: number;
  }>;
  gradeDistribution: Array<{
    grade: string;
    label: string;
    count: number;
    isPass: boolean;
  }>;
  examSummaries: Array<{
    examination_id: string;
    name: string;
    academic_year: string;
    semester: string;
    status: string;
    published_at: string | null;
    total_students: number;
    passed_students: number;
    pass_percentage: number | null;
    avg_sgpa: number | null;
  }>;
}

interface AdminAnalyticsViewProps {
  analytics: AdminAnalyticsData;
  departments: Department[];
  semesters: Semester[];
  deptFilter: string;
  semFilter: string;
  onDeptChange: (val: string) => void;
  onSemChange: (val: string) => void;
}

export function AdminAnalyticsView({
  analytics,
  departments,
  semesters,
  deptFilter,
  semFilter,
  onDeptChange,
  onSemChange,
}: AdminAnalyticsViewProps) {
  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 flex flex-wrap items-end gap-4">
        <div className="w-56">
          <label className="block text-xs font-medium text-slate-600 mb-1">Filter Department</label>
          <select
            value={deptFilter}
            onChange={(e) => onDeptChange(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-slate-800"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="w-52">
          <label className="block text-xs font-medium text-slate-600 mb-1">Filter Semester</label>
          <select
            value={semFilter}
            onChange={(e) => onSemChange(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs text-slate-800"
          >
            <option value="">All published semesters</option>
            {semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <h3 className="font-display font-bold text-base text-[#173B68]">Department-wise Pass Percentage</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Published results pass rate by engineering department</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.departmentPass} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="department" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Bar dataKey="passPercentage" name="Pass %" fill="#19A875" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <h3 className="font-display font-bold text-base text-[#173B68]">Semester-wise Pass % &amp; Trend</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Progression of average SGPA across published semesters</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.semesterPass} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="semester" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 10]} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Line type="monotone" dataKey="avgSgpa" name="Avg SGPA" stroke="#173B68" strokeWidth={2.5} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <h3 className="font-display font-bold text-base text-[#173B68]">Subject-wise Average Score (%)</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Mean marks percentage across published courses</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.subjectPerformance.slice(0, 10)} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Bar dataKey="avgScore" name="Avg Score %" fill="#3778D5" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <h3 className="font-display font-bold text-base text-[#173B68]">Institutional Grade Distribution</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Published grades awarded across filtered records</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.gradeDistribution} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="grade" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Bar dataKey="count" name="Awards" radius={[6, 6, 0, 0]} maxBarSize={40}>
                  {analytics.gradeDistribution.map((entry) => (
                    <Cell key={entry.grade} fill={entry.isPass ? '#173B68' : '#DC4545'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Examination Result Summaries */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0]">
          <h3 className="font-display font-bold text-base text-[#173B68]">Examination Result Summaries</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-xs font-semibold text-slate-600">
                <th className="py-3 px-6 text-left">Examination</th>
                <th className="py-3 px-4 text-left">Academic Year</th>
                <th className="py-3 px-4 text-left">Semester</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Students</th>
                <th className="py-3 px-4 text-right">Pass %</th>
                <th className="py-3 px-6 text-right">Avg SGPA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {analytics.examSummaries.map((ex) => (
                <tr key={ex.examination_id} className="hover:bg-[#F8FAFC]">
                  <td className="py-3 px-6 font-medium text-[#173B68]">{ex.name}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{ex.academic_year}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{ex.semester}</td>
                  <td
                    className={`py-3 px-4 text-center text-xs font-semibold capitalize ${
                      ex.status === 'published' ? 'text-[#19A875]' : 'text-[#F59E0B]'
                    }`}
                  >
                    {ex.status.replace('_', ' ')}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">{ex.total_students || '—'}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                    {ex.pass_percentage !== null ? `${ex.pass_percentage}%` : '—'}
                  </td>
                  <td className="py-3 px-6 text-right font-mono text-xs font-semibold tabular-nums">
                    {ex.avg_sgpa !== null ? ex.avg_sgpa.toFixed(2) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
