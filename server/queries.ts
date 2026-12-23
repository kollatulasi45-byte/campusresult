import type {
  AuthSessionUser,
  ComputedSubjectResult,
  Profile,
  PublishedSemesterResult,
} from '../src/types/campus.ts';
import { calculateCumulativeCgpa, evaluateSubjectMark, roundTo } from './calculations.ts';
import type { CampusDatabase } from './db.ts';

export function sanitizeProfile(profile: {
  id: string;
  email: string;
  identifier: string;
  full_name: string;
  role: Profile['role'];
  avatar_url: string;
  phone: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}): Profile {
  return {
    id: profile.id,
    email: profile.email,
    identifier: profile.identifier,
    full_name: profile.full_name,
    role: profile.role,
    avatar_url: profile.avatar_url,
    phone: profile.phone,
    active: profile.active,
    created_at: profile.created_at,
    updated_at: profile.updated_at,
  };
}

export function buildSessionUser(db: CampusDatabase, profileId: string): AuthSessionUser | null {
  const prof = db.profiles.find((p) => p.id === profileId && p.active);
  if (!prof) return null;

  let student: AuthSessionUser['student'] = null;
  let faculty: AuthSessionUser['faculty'] = null;

  if (prof.role === 'student') {
    const st = db.students.find((s) => s.profile_id === prof.id);
    if (st) {
      const dept = db.departments.find((d) => d.id === st.department_id);
      const sem = db.semesters.find((s) => s.id === st.current_semester_id);
      const ay = sem ? db.academic_years.find((a) => a.id === sem.academic_year_id) : null;
      student = {
        ...st,
        department_name: dept?.name ?? 'Unknown Department',
        department_code: dept?.code ?? '',
        current_semester_label: sem?.label ?? 'Semester',
        current_semester_number: sem?.number ?? 1,
        academic_year_label: ay?.label ?? '',
      };
    }
  } else if (prof.role === 'faculty') {
    const fac = db.faculty.find((f) => f.profile_id === prof.id);
    if (fac) {
      const dept = db.departments.find((d) => d.id === fac.department_id);
      faculty = {
        ...fac,
        department_name: dept?.name ?? 'Unknown Department',
        department_code: dept?.code ?? '',
      };
    }
  }

  return {
    profile: sanitizeProfile(prof),
    student,
    faculty,
    institution: db.institution_settings,
  };
}

/**
 * Strictly returns ONLY officially published, non-revoked results for a student.
 * Draft, submitted, approved-but-unpublished marks are NEVER included here.
 */
export function getStudentPublishedResults(
  db: CampusDatabase,
  studentId: string
): PublishedSemesterResult[] {
  const officialResults = db.results
    .filter((r) => r.student_id === studentId && !r.is_revoked)
    .filter((r) => {
      const exam = db.examinations.find((e) => e.id === r.examination_id);
      return exam?.status === 'published';
    })
    .sort((a, b) => {
      const semA = db.semesters.find((s) => s.id === a.semester_id)?.number ?? 0;
      const semB = db.semesters.find((s) => s.id === b.semester_id)?.number ?? 0;
      return semA - semB;
    });

  const runningHistory: Array<{ totalCredits: number; sgpa: number }> = [];

  return officialResults.map((res) => {
    const exam = db.examinations.find((e) => e.id === res.examination_id)!;
    const sem = db.semesters.find((s) => s.id === res.semester_id)!;
    const ay = db.academic_years.find((a) => a.id === res.academic_year_id)!;

    const marks = db.marks.filter(
      (m) =>
        m.student_id === studentId &&
        m.examination_id === res.examination_id &&
        m.status === 'published'
    );

    let sumMarks = 0;
    let sumMax = 0;

    const subjects: ComputedSubjectResult[] = marks
      .map((m) => {
        const sub = db.subjects.find((s) => s.id === m.subject_id);
        if (!sub) return null;
        const internal = m.internal_marks ?? 0;
        const external = m.external_marks ?? 0;
        const evalRes = evaluateSubjectMark(sub, internal, external, db.grades, db.institution_settings);
        sumMarks += evalRes.total;
        sumMax += evalRes.maxTotal;
        return {
          subject_id: sub.id,
          subject_code: sub.code,
          subject_name: sub.name,
          subject_type: sub.subject_type,
          credits: sub.credits,
          internal_max: sub.internal_max,
          external_max: sub.external_max,
          pass_internal_min: sub.pass_internal_min,
          pass_external_min: sub.pass_external_min,
          pass_total_min: sub.pass_total_min,
          internal_marks: internal,
          external_marks: external,
          total_marks: evalRes.total,
          max_marks: evalRes.maxTotal,
          percentage: evalRes.percentage,
          grade: evalRes.grade,
          grade_label: evalRes.gradeLabel,
          grade_points: evalRes.gradePoints,
          result_status: evalRes.passed ? ('PASS' as const) : ('FAIL' as const),
          remarks: m.remarks || evalRes.failReason || '',
          mark_id: m.id,
        };
      })
      .filter((x): x is ComputedSubjectResult => x !== null)
      .sort((a, b) => a.subject_code.localeCompare(b.subject_code));

    runningHistory.push({ totalCredits: res.total_credits, sgpa: res.sgpa });
    const cgpa = calculateCumulativeCgpa(runningHistory, db.institution_settings.sgpa_rounding_decimals);

    return {
      result_id: res.id,
      examination_id: exam.id,
      examination_name: exam.name,
      exam_type: exam.exam_type,
      academic_year_id: ay.id,
      academic_year_label: ay.label,
      semester_id: sem.id,
      semester_number: sem.number,
      semester_label: sem.label,
      total_credits: res.total_credits,
      earned_credits: res.earned_credits,
      sgpa: res.sgpa,
      cumulative_cgpa: cgpa,
      backlog_count: res.backlog_count,
      pass_status: res.pass_status,
      verification_code: res.verification_code,
      published_at: res.published_at,
      percentage: sumMax > 0 ? roundTo((sumMarks / sumMax) * 100, 2) : 0,
      subjects,
    };
  });
}

export function buildAdminAnalytics(db: CampusDatabase, filters?: { department_id?: string; semester_id?: string }) {
  const publishedResults = db.results.filter((r) => {
    if (r.is_revoked) return false;
    const exam = db.examinations.find((e) => e.id === r.examination_id);
    if (!exam || exam.status !== 'published') return false;
    if (filters?.semester_id && r.semester_id !== filters.semester_id) return false;
    if (filters?.department_id) {
      const stu = db.students.find((s) => s.id === r.student_id);
      if (!stu || stu.department_id !== filters.department_id) return false;
    }
    return true;
  });

  // Department-wise pass percentage
  const departmentPass = db.departments.map((dept) => {
    const deptResults = publishedResults.filter((r) => {
      const stu = db.students.find((s) => s.id === r.student_id);
      return stu?.department_id === dept.id;
    });
    const total = deptResults.length;
    const passed = deptResults.filter((r) => r.pass_status === 'PASS').length;
    const avgSgpa = total > 0 ? roundTo(deptResults.reduce((acc, r) => acc + r.sgpa, 0) / total, 2) : 0;
    return {
      department_id: dept.id,
      department: dept.code,
      name: dept.name,
      total,
      passed,
      passPercentage: total > 0 ? roundTo((passed / total) * 100, 1) : 0,
      avgSgpa,
    };
  });

  // Semester-wise pass percentage & average SGPA
  const semesterPass = db.semesters
    .map((sem) => {
      const semResults = publishedResults.filter((r) => r.semester_id === sem.id);
      const total = semResults.length;
      const passed = semResults.filter((r) => r.pass_status === 'PASS').length;
      const avgSgpa = total > 0 ? roundTo(semResults.reduce((acc, r) => acc + r.sgpa, 0) / total, 2) : 0;
      return {
        semester_id: sem.id,
        semester: `Sem ${sem.number}`,
        label: sem.label,
        total,
        passed,
        passPercentage: total > 0 ? roundTo((passed / total) * 100, 1) : 0,
        avgSgpa,
      };
    })
    .filter((s) => s.total > 0);

  // Subject-wise performance & Grade Distribution
  const gradeCounts = new Map<string, number>();
  for (const g of db.grades) gradeCounts.set(g.code, 0);

  const subjectMap = new Map<
    string,
    { code: string; name: string; count: number; passed: number; totalPct: number }
  >();

  const pubExamIds = new Set(db.examinations.filter((e) => e.status === 'published').map((e) => e.id));

  for (const mark of db.marks) {
    if (mark.status !== 'published' || !pubExamIds.has(mark.examination_id)) continue;
    const stu = db.students.find((s) => s.id === mark.student_id);
    if (!stu) continue;
    if (filters?.department_id && stu.department_id !== filters.department_id) continue;
    const exam = db.examinations.find((e) => e.id === mark.examination_id);
    if (filters?.semester_id && exam?.semester_id !== filters.semester_id) continue;
    const sub = db.subjects.find((s) => s.id === mark.subject_id);
    if (!sub) continue;

    const evalRes = evaluateSubjectMark(
      sub,
      mark.internal_marks ?? 0,
      mark.external_marks ?? 0,
      db.grades,
      db.institution_settings
    );
    gradeCounts.set(evalRes.grade, (gradeCounts.get(evalRes.grade) ?? 0) + 1);

    const existing = subjectMap.get(sub.id) || {
      code: sub.code,
      name: sub.name,
      count: 0,
      passed: 0,
      totalPct: 0,
    };
    existing.count += 1;
    if (evalRes.passed) existing.passed += 1;
    existing.totalPct += evalRes.percentage;
    subjectMap.set(sub.id, existing);
  }

  const subjectPerformance = Array.from(subjectMap.values())
    .map((s) => ({
      code: s.code,
      name: s.name,
      students: s.count,
      avgScore: s.count > 0 ? roundTo(s.totalPct / s.count, 1) : 0,
      passRate: s.count > 0 ? roundTo((s.passed / s.count) * 100, 1) : 0,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const gradeDistribution = [...db.grades]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((g) => ({
      grade: g.code,
      label: g.label,
      count: gradeCounts.get(g.code) ?? 0,
      isPass: g.is_pass,
    }));

  const examSummaries = db.examinations.map((exam) => {
    const sem = db.semesters.find((s) => s.id === exam.semester_id);
    const ay = db.academic_years.find((a) => a.id === exam.academic_year_id);
    const exResults = db.results.filter((r) => r.examination_id === exam.id && !r.is_revoked);
    const total = exResults.length;
    const passed = exResults.filter((r) => r.pass_status === 'PASS').length;
    return {
      examination_id: exam.id,
      name: exam.name,
      academic_year: ay?.code ?? '',
      semester: sem?.label ?? '',
      status: exam.status,
      published_at: exam.published_at,
      total_students: total,
      passed_students: passed,
      pass_percentage: total > 0 ? roundTo((passed / total) * 100, 1) : null,
      avg_sgpa: total > 0 ? roundTo(exResults.reduce((a, b) => a + b.sgpa, 0) / total, 2) : null,
    };
  });

  return {
    departmentPass,
    semesterPass,
    subjectPerformance,
    gradeDistribution,
    examSummaries,
  };
}
