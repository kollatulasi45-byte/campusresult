import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import { Plus, Trash2, RotateCcw } from 'lucide-react';
import type { GradeRule, InstitutionSettings, PublishedSemesterResult } from '../types/campus';

interface SgpaCalculatorPageProps {
  results: PublishedSemesterResult[];
  gradingScale: GradeRule[];
  institution: InstitutionSettings;
}

interface SimRow {
  id: string;
  name: string;
  credits: number;
  gradeCode: string;
}

function roundTo(val: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * f) / f;
}

export function SgpaCalculatorPage({
  results,
  gradingScale,
  institution,
}: SgpaCalculatorPageProps) {
  const decimals = institution.sgpa_rounding_decimals;
  const sortedScale = useMemo(
    () => [...gradingScale].sort((a, b) => b.grade_points - a.grade_points),
    [gradingScale]
  );

  const defaultRows: SimRow[] = useMemo(() => {
    const latest = results[results.length - 1];
    if (latest) {
      return latest.subjects.map((s) => ({
        id: s.subject_id,
        name: `${s.subject_code} — ${s.subject_name}`,
        credits: s.credits,
        gradeCode: s.grade,
      }));
    }
    return [
      { id: 'sim_1', name: 'Engineering Mathematics', credits: 4, gradeCode: sortedScale[1]?.code || 'A+' },
      { id: 'sim_2', name: 'Core Engineering Subject I', credits: 4, gradeCode: sortedScale[2]?.code || 'A' },
      { id: 'sim_3', name: 'Core Engineering Subject II', credits: 3, gradeCode: sortedScale[0]?.code || 'O' },
      { id: 'sim_4', name: 'Engineering Laboratory', credits: 2, gradeCode: sortedScale[0]?.code || 'O' },
    ];
  }, [results, sortedScale]);

  const [rows, setRows] = useState<SimRow[]>(defaultRows);

  const gradePointMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of gradingScale) map.set(g.code, g.grade_points);
    return map;
  }, [gradingScale]);

  const simCalc = useMemo(() => {
    let totalCredits = 0;
    let earnedCredits = 0;
    let weighted = 0;
    for (const row of rows) {
      const gp = gradePointMap.get(row.gradeCode) ?? 0;
      const rule = gradingScale.find((g) => g.code === row.gradeCode);
      totalCredits += Number(row.credits) || 0;
      weighted += (Number(row.credits) || 0) * gp;
      if (rule?.is_pass) earnedCredits += Number(row.credits) || 0;
    }
    const sgpa = totalCredits > 0 ? roundTo(weighted / totalCredits, decimals) : 0;
    return { totalCredits, earnedCredits, weighted, sgpa };
  }, [rows, gradePointMap, gradingScale, decimals]);

  const projectedCgpa = useMemo(() => {
    let totalCredits = simCalc.totalCredits;
    let weighted = simCalc.totalCredits * simCalc.sgpa;
    // Use published semesters except the last one if simulator mirrors the latest semester
    for (const sem of results) {
      totalCredits += sem.total_credits;
      weighted += sem.total_credits * sem.sgpa;
    }
    return totalCredits > 0 ? roundTo(weighted / totalCredits, decimals) : 0;
  }, [results, simCalc, decimals]);

  const officialCgpa = useMemo(() => {
    if (results.length === 0) return 0;
    return results[results.length - 1].cumulative_cgpa;
  }, [results]);

  const gradeDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of sortedScale) counts.set(g.code, 0);
    for (const r of results) {
      for (const s of r.subjects) {
        counts.set(s.grade, (counts.get(s.grade) ?? 0) + 1);
      }
    }
    return sortedScale.map((g) => ({
      grade: g.code,
      count: counts.get(g.code) ?? 0,
      isPass: g.is_pass,
    }));
  }, [results, sortedScale]);

  const semesterComparison = useMemo(
    () =>
      results.map((r) => ({
        semester: `Sem ${r.semester_number}`,
        SGPA: r.sgpa,
        CGPA: r.cumulative_cgpa,
      })),
    [results]
  );

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `sim_${Date.now()}`,
        name: `Planned Subject ${prev.length + 1}`,
        credits: 3,
        gradeCode: sortedScale[2]?.code || sortedScale[0]?.code || 'A',
      },
    ]);
  };

  const updateRow = (id: string, patch: Partial<SimRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight">
          SGPA &amp; CGPA Calculator
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Configured to {institution.grading_scale_name} · Rounded to {decimals} decimal place{decimals === 1 ? '' : 's'}
        </p>
      </div>

      {/* Formula & Configured Scale Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-[#173B68]">Interactive SGPA Planner</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust credits or expected grades to estimate semester SGPA and cumulative CGPA.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRows(defaultRows)}
                className="h-8 px-3 rounded-lg border border-[#CBD5E1] text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
              <button
                type="button"
                onClick={addRow}
                className="h-8 px-3 rounded-lg bg-[#3778D5] hover:bg-[#2862B8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Subject
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F7FA] border-y border-[#E2E8F0] text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3 text-left">Subject</th>
                  <th className="py-2.5 px-2 text-right w-24">Credits</th>
                  <th className="py-2.5 px-2 text-center w-28">Grade</th>
                  <th className="py-2.5 px-2 text-right w-20">GP</th>
                  <th className="py-2.5 px-2 text-right w-20">Cr × GP</th>
                  <th className="py-2.5 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {rows.map((row) => {
                  const gp = gradePointMap.get(row.gradeCode) ?? 0;
                  return (
                    <tr key={row.id}>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) => updateRow(row.id, { name: e.target.value })}
                          className="w-full h-9 px-2.5 rounded-md border border-[#E2E8F0] text-xs text-slate-800 focus:outline-none focus:border-[#3778D5]"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0.5}
                          max={10}
                          step={0.5}
                          value={row.credits}
                          onChange={(e) => updateRow(row.id, { credits: Number(e.target.value) })}
                          className="w-full h-9 px-2 rounded-md border border-[#E2E8F0] text-xs text-right font-mono tabular-nums focus:outline-none focus:border-[#3778D5]"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <select
                          value={row.gradeCode}
                          onChange={(e) => updateRow(row.id, { gradeCode: e.target.value })}
                          className="w-full h-9 px-2 rounded-md border border-[#E2E8F0] bg-white text-xs font-semibold text-[#173B68] focus:outline-none focus:border-[#3778D5]"
                        >
                          {sortedScale.map((g) => (
                            <option key={g.id} value={g.code}>
                              {g.code} ({g.grade_points})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-xs tabular-nums text-slate-700">
                        {gp.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-xs font-semibold tabular-nums text-[#173B68]">
                        {(row.credits * gp).toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          className="p-1.5 text-slate-400 hover:text-[#DC4545] cursor-pointer"
                          aria-label="Remove subject"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Calculated SGPA</p>
              <p className="font-mono font-bold text-2xl text-[#173B68] tabular-nums mt-0.5">
                {simCalc.sgpa.toFixed(decimals)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">Official CGPA</p>
              <p className="font-mono font-bold text-2xl text-slate-700 tabular-nums mt-0.5">
                {officialCgpa.toFixed(decimals)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">Projected CGPA*</p>
              <p className="font-mono font-bold text-2xl text-[#3778D5] tabular-nums mt-0.5">
                {projectedCgpa.toFixed(decimals)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">Credits Earned</p>
              <p className="font-mono font-bold text-2xl text-[#19A875] tabular-nums mt-0.5">
                {simCalc.earnedCredits}/{simCalc.totalCredits}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            * Projected CGPA adds the planner row above as a new upcoming semester alongside your officially published semesters.
          </p>
        </div>

        {/* Grading Rules & Formula Reference */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
            <h2 className="font-display font-bold text-base text-[#173B68]">Configured Grading Scale</h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {institution.grading_scale_name}
            </p>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-slate-500">
                  <th className="py-2 text-left font-semibold">Grade</th>
                  <th className="py-2 text-left font-semibold">Description</th>
                  <th className="py-2 text-right font-semibold">Range (%)</th>
                  <th className="py-2 text-right font-semibold">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {sortedScale.map((g) => (
                  <tr key={g.id}>
                    <td className={`py-2 font-bold ${g.is_pass ? 'text-[#173B68]' : 'text-[#DC4545]'}`}>
                      {g.code}
                    </td>
                    <td className="py-2 text-slate-700">{g.label}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600">
                      {g.min_percentage}–{g.max_percentage}
                    </td>
                    <td className="py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {g.grade_points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-3 text-xs text-slate-600">
            <h3 className="font-display font-bold text-sm text-[#173B68]">Calculation Formulas</h3>
            <div className="p-3 rounded-lg bg-[#F5F7FA] font-mono text-[11px] text-[#173B68]">
              SGPA = Sum(Subject Credits × Grade Points) / Total Semester Credits
            </div>
            <div className="p-3 rounded-lg bg-[#F5F7FA] font-mono text-[11px] text-[#173B68]">
              CGPA = Sum(Semester Credits × Semester SGPA) / Total Credits
            </div>
            <p className="text-[11px] text-slate-500">
              Current sum in planner:{' '}
              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                {simCalc.weighted.toFixed(2)} ÷ {simCalc.totalCredits} = {simCalc.sgpa.toFixed(decimals)}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Analytics: Grade Distribution & Semester Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <h2 className="font-display font-bold text-base text-[#173B68]">Published Grade Distribution</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Count of subjects by letter grade across published semesters</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gradeDistribution} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="grade" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
                  {gradeDistribution.map((entry) => (
                    <Cell key={entry.grade} fill={entry.isPass ? '#3778D5' : '#DC4545'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <h2 className="font-display font-bold text-base text-[#173B68]">Semester-wise Comparison</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Side-by-side SGPA vs. cumulative CGPA across published terms</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={semesterComparison} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="semester" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }} />
                <Bar dataKey="SGPA" fill="#3778D5" radius={[6, 6, 0, 0]} maxBarSize={32} />
                <Bar dataKey="CGPA" fill="#173B68" radius={[6, 6, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
