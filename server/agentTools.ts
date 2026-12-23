import { createId, type CampusDatabase } from './db.ts';
import { evaluateSubjectMark, roundTo } from './calculations.ts';
import { buildAdminAnalytics, getStudentPublishedResults } from './queries.ts';
import type {
  AiChangePreviewItem,
  AiReportTable,
  AiRiskLevel,
  NotificationCategory,
  ProfileRecord,
  UserRole,
} from '../src/types/campus.ts';

export type PlannedMutation =
  | {
      kind: 'create_student';
      full_name: string;
      email: string;
      roll_number: string;
      hall_ticket_number: string;
      department_id: string;
      branch: string;
      year: number;
      current_semester_id: string;
      section: string;
    }
  | {
      kind: 'update_student';
      student_id: string;
      patch: {
        roll_number?: string;
        department_id?: string;
        branch?: string;
        year?: number;
        current_semester_id?: string;
        section?: string;
        status?: 'active' | 'inactive' | 'graduated';
      };
    }
  | { kind: 'deactivate_student'; student_id: string }
  | {
      kind: 'create_faculty';
      full_name: string;
      email: string;
      employee_code: string;
      department_id: string;
      designation: string;
      specialization: string;
    }
  | {
      kind: 'update_faculty';
      faculty_id: string;
      patch: {
        department_id?: string;
        designation?: string;
        specialization?: string;
        status?: 'active' | 'inactive';
      };
    }
  | { kind: 'deactivate_faculty'; faculty_id: string }
  | {
      kind: 'assign_faculty';
      faculty_id: string;
      subject_id: string;
      semester_id: string;
      section: string;
      can_enter_internal: boolean;
      can_enter_external: boolean;
    }
  | {
      kind: 'create_subject';
      code: string;
      name: string;
      department_id: string;
      semester_number: number;
      credits: number;
      internal_max: number;
      external_max: number;
      pass_internal_min: number;
      pass_external_min: number;
      pass_total_min: number;
      subject_type: 'theory' | 'lab' | 'project';
    }
  | {
      kind: 'update_subject';
      subject_id: string;
      patch: {
        code?: string;
        name?: string;
        department_id?: string;
        semester_number?: number;
        credits?: number;
        internal_max?: number;
        external_max?: number;
        pass_internal_min?: number;
        pass_external_min?: number;
        pass_total_min?: number;
        subject_type?: 'theory' | 'lab' | 'project';
      };
    }
  | { kind: 'delete_subject'; subject_id: string }
  | {
      kind: 'create_exam';
      name: string;
      academic_year_id: string;
      semester_id: string;
      exam_type: 'regular' | 'supplementary';
      start_date: string;
      end_date: string;
      memo_prefix: string;
    }
  | {
      kind: 'update_exam';
      examination_id: string;
      patch: {
        name?: string;
        semester_id?: string;
        exam_type?: 'regular' | 'supplementary';
        start_date?: string;
        end_date?: string;
        memo_prefix?: string;
      };
    }
  | { kind: 'cancel_exam'; examination_id: string; reason: string }
  | {
      kind: 'update_mark';
      mark_id: string;
      student_id: string;
      subject_id: string;
      examination_id: string;
      new_internal: number | null;
      new_external: number | null;
      remarks?: string;
    }
  | {
      kind: 'create_mark';
      student_id: string;
      subject_id: string;
      examination_id: string;
      new_internal: number | null;
      new_external: number | null;
      remarks?: string;
    }
  | {
      kind: 'submit_subject_marks';
      subject_id: string;
      examination_id: string;
      mark_ids: string[];
    }
  | {
      kind: 'review_submission';
      subject_id: string;
      examination_id: string;
      decision: 'approve' | 'reject';
      remarks: string;
    }
  | { kind: 'exam_status'; examination_id: string; action: 'publish' | 'revoke'; reason: string }
  | { kind: 'recalculate_results'; examination_id: string }
  | {
      kind: 'update_institution_settings';
      patch: {
        name?: string;
        short_name?: string;
        affiliation?: string;
        controller_name?: string;
        grading_scale_name?: string;
        sgpa_rounding_decimals?: number;
        allow_external_marks_by_faculty?: boolean;
        pass_percentage_formula?: 'total_and_component_min' | 'total_only';
      };
    }
  | {
      kind: 'update_grade_rule';
      grade_id: string;
      patch: {
        label?: string;
        min_percentage?: number;
        max_percentage?: number;
        grade_points?: number;
        is_pass?: boolean;
      };
    }
  | { kind: 'create_academic_year'; code: string; label: string; is_current: boolean }
  | {
      kind: 'update_semester';
      semester_id: string;
      patch: { label?: string; start_date?: string; end_date?: string; is_current?: boolean };
    }
  | {
      kind: 'create_department';
      code: string;
      name: string;
      short_name: string;
      hod_name: string;
    }
  | {
      kind: 'update_department';
      department_id: string;
      patch: { name?: string; short_name?: string; hod_name?: string; active?: boolean };
    }
  | {
      kind: 'create_notification';
      target_role: UserRole | 'all';
      title: string;
      message: string;
      category: NotificationCategory;
    }
  | {
      kind: 'update_own_profile';
      profile_id: string;
      patch: { full_name?: string; phone?: string };
    }
  | {
      kind: 'create_revaluation';
      student_id: string;
      subject_id: string;
      examination_id: string;
      reason: string;
    };

export interface PlanAccumulator {
  changes: AiChangePreviewItem[];
  mutations: PlannedMutation[];
  summaries: string[];
  operationTitle: string;
  targetModule: string;
  riskLevel: AiRiskLevel;
  metadataRows: Array<{ key: string; value: string }>;
  reports: AiReportTable[];
  workingDepartment?: string;
  workingSemester?: string;
}

export function escalateRisk(acc: PlanAccumulator, level: AiRiskLevel): void {
  const rank: Record<AiRiskLevel, number> = { low: 0, standard: 1, elevated: 2 };
  if (rank[level] > rank[acc.riskLevel]) {
    acc.riskLevel = level;
  }
}

export function getFacultyPermission(
  db: CampusDatabase,
  actor: ProfileRecord,
  subjectId: string,
  section?: string
) {
  if (actor.role === 'admin') {
    return { allowed: true, canEnterInternal: true, canEnterExternal: true, facultyId: null as string | null };
  }
  if (actor.role !== 'faculty') {
    return { allowed: false, canEnterInternal: false, canEnterExternal: false, facultyId: null as string | null };
  }
  const fac = db.faculty.find((f) => f.profile_id === actor.id && f.status === 'active');
  if (!fac) {
    return { allowed: false, canEnterInternal: false, canEnterExternal: false, facultyId: null as string | null };
  }
  const matches = db.faculty_subject_assignments.filter(
    (a) =>
      a.faculty_id === fac.id &&
      a.subject_id === subjectId &&
      (!section || a.section.toLowerCase() === section.toLowerCase())
  );
  if (matches.length === 0) {
    return { allowed: false, canEnterInternal: false, canEnterExternal: false, facultyId: fac.id };
  }
  const globalExt = db.institution_settings.allow_external_marks_by_faculty;
  return {
    allowed: true,
    canEnterInternal: matches.some((m) => m.can_enter_internal),
    canEnterExternal: globalExt && matches.some((m) => m.can_enter_external),
    facultyId: fac.id,
  };
}

export function findDepartment(db: CampusDatabase, query?: string) {
  if (!query?.trim()) return null;
  const q = query.trim().toLowerCase();
  return (
    db.departments.find(
      (d) => d.id.toLowerCase() === q || d.code.toLowerCase() === q || d.short_name.toLowerCase() === q
    ) ||
    db.departments.find((d) => d.name.toLowerCase().includes(q) || q.includes(d.code.toLowerCase())) ||
    null
  );
}

export function findStudent(db: CampusDatabase, query?: string) {
  if (!query?.trim()) return null;
  const q = query.trim().toLowerCase();
  const direct = db.students.find(
    (s) =>
      s.id.toLowerCase() === q ||
      s.roll_number.toLowerCase() === q ||
      s.hall_ticket_number.toLowerCase() === q
  );
  if (direct) return direct;
  const prof = db.profiles.find(
    (p) => p.role === 'student' && (p.full_name.toLowerCase().includes(q) || p.email.toLowerCase() === q)
  );
  return prof ? db.students.find((s) => s.profile_id === prof.id) || null : null;
}

export function findFaculty(db: CampusDatabase, query?: string) {
  if (!query?.trim()) return null;
  const q = query.trim().toLowerCase();
  const direct = db.faculty.find((f) => f.id.toLowerCase() === q || f.employee_code.toLowerCase() === q);
  if (direct) return direct;
  const prof = db.profiles.find(
    (p) => p.role === 'faculty' && (p.full_name.toLowerCase().includes(q) || p.email.toLowerCase() === q)
  );
  return prof ? db.faculty.find((f) => f.profile_id === prof.id) || null : null;
}

export function findSubject(db: CampusDatabase, query?: string) {
  if (!query?.trim()) return null;
  const q = query.trim().toLowerCase();
  return (
    db.subjects.find((s) => s.id.toLowerCase() === q || s.code.toLowerCase() === q) ||
    db.subjects.find((s) => s.name.toLowerCase().includes(q)) ||
    null
  );
}

export function findSemester(db: CampusDatabase, query?: string | number) {
  if (query === undefined || query === null || String(query).trim() === '') return null;
  const q = String(query).trim().toLowerCase();
  if (/^\d+$/.test(q)) {
    const num = Number(q);
    return db.semesters.find((s) => s.number === num) || null;
  }
  return (
    db.semesters.find((s) => s.id.toLowerCase() === q || s.label.toLowerCase() === q) ||
    db.semesters.find((s) => s.label.toLowerCase().includes(q)) ||
    null
  );
}

export function findExamForSubject(db: CampusDatabase, subjectId: string, studentId?: string, examQuery?: string) {
  if (examQuery?.trim()) {
    const eq = examQuery.trim().toLowerCase();
    const matched = db.examinations.find((e) => e.id.toLowerCase() === eq || e.name.toLowerCase().includes(eq));
    if (matched) return matched;
  }
  const existing = db.marks
    .filter((m) => m.subject_id === subjectId && (!studentId || m.student_id === studentId))
    .map((m) => db.examinations.find((e) => e.id === m.examination_id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  if (existing.length > 0) {
    const editable = existing.find((e) => e.status === 'marks_entry' || e.status === 'draft' || e.status === 'revoked');
    return editable || existing[existing.length - 1];
  }
  const sub = db.subjects.find((s) => s.id === subjectId);
  if (sub) {
    const sem = db.semesters.find((s) => s.number === sub.semester_number);
    if (sem) {
      const semExam = db.examinations.find((e) => e.semester_id === sem.id);
      if (semExam) return semExam;
    }
  }
  return db.examinations.find((e) => e.status === 'marks_entry') || db.examinations[db.examinations.length - 1] || null;
}

type ToolDecl = {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export function buildAgentToolsForRole(role: UserRole): ToolDecl[] {
  const base: ToolDecl[] = [
    {
      type: 'function',
      name: 'update_own_profile',
      description: 'Stage an update to the currently signed-in user own full name or phone number.',
      parameters: {
        type: 'object',
        properties: {
          full_name: { type: 'string' },
          phone: { type: 'string' },
        },
      },
    },
  ];

  if (role === 'student') {
    base.push(
      {
        type: 'function',
        name: 'calculate_sgpa_cgpa',
        description: 'View the signed-in student officially published SGPA, CGPA, credits, and backlog summary.',
        parameters: { type: 'object', properties: {} },
      },
      {
        type: 'function',
        name: 'create_revaluation_request',
        description: 'Stage a revaluation/correction request on one of the student own published subjects.',
        parameters: {
          type: 'object',
          properties: {
            subject_code: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['subject_code', 'reason'],
        },
      }
    );
    return base;
  }

  // Faculty & Admin shared tools
  base.push(
    {
      type: 'function',
      name: 'search_students',
      description: 'Search students by roll number, name, department code, year, semester, or section.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          department_code: { type: 'string' },
          year: { type: 'integer' },
          section: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'search_subjects',
      description: 'Search subjects by code, name, department, or semester number.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          department_code: { type: 'string' },
          semester_number: { type: 'integer' },
        },
      },
    },
    {
      type: 'function',
      name: 'search_examinations',
      description: 'List or filter examinations and their status/dates.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
      },
    },
    {
      type: 'function',
      name: 'search_marks',
      description: 'Look up student marks for a subject, student, or examination.',
      parameters: {
        type: 'object',
        properties: {
          student_query: { type: 'string' },
          subject_code: { type: 'string' },
          exam_query: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'find_mark_anomalies',
      description: 'Find missing marks, invalid/out-of-range marks, failed students, or passed students and generate a report table.',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['missing', 'invalid', 'failed', 'passed'] },
          subject_code: { type: 'string' },
          exam_query: { type: 'string' },
        },
        required: ['mode'],
      },
    },
    {
      type: 'function',
      name: 'update_marks',
      description: 'Stage an update to internal marks (and external marks if authorized) for a single student and subject.',
      parameters: {
        type: 'object',
        properties: {
          student_query: { type: 'string' },
          subject_code: { type: 'string' },
          exam_query: { type: 'string' },
          internal_marks: { type: 'number' },
          external_marks: { type: 'number' },
          remarks: { type: 'string' },
        },
        required: ['student_query', 'subject_code'],
      },
    },
    {
      type: 'function',
      name: 'bulk_update_marks',
      description: 'Stage a bulk internal mark adjustment (delta or fixed value) for students in a subject, optionally filtered by department, year, or section.',
      parameters: {
        type: 'object',
        properties: {
          subject_code: { type: 'string' },
          exam_query: { type: 'string' },
          department_code: { type: 'string' },
          year: { type: 'integer' },
          section: { type: 'string' },
          mode: { type: 'string', enum: ['delta', 'set'] },
          value: { type: 'number' },
          remarks: { type: 'string' },
        },
        required: ['subject_code', 'mode', 'value'],
      },
    },
    {
      type: 'function',
      name: 'submit_subject_marks',
      description: 'Stage submitting draft or returned marks for a subject to the Examination Office.',
      parameters: {
        type: 'object',
        properties: {
          subject_code: { type: 'string' },
          exam_query: { type: 'string' },
        },
        required: ['subject_code'],
      },
    },
    {
      type: 'function',
      name: 'calculate_sgpa_cgpa',
      description: 'Calculate and display SGPA, CGPA, credits earned, and subject breakdown for a specific student.',
      parameters: {
        type: 'object',
        properties: { student_query: { type: 'string' } },
        required: ['student_query'],
      },
    }
  );

  if (role === 'admin') {
    base.push(
      {
        type: 'function',
        name: 'create_student',
        description: 'Stage creating a new student record (with generated one-time temporary password on execution).',
        parameters: {
          type: 'object',
          properties: {
            full_name: { type: 'string' },
            email: { type: 'string' },
            roll_number: { type: 'string' },
            hall_ticket_number: { type: 'string' },
            department_code: { type: 'string' },
            branch: { type: 'string' },
            year: { type: 'integer' },
            semester_number: { type: 'integer' },
            section: { type: 'string' },
          },
          required: ['full_name', 'email', 'roll_number', 'department_code'],
        },
      },
      {
        type: 'function',
        name: 'update_student',
        description: 'Stage updating a student registration number, department, branch, year, semester, section, or status.',
        parameters: {
          type: 'object',
          properties: {
            student_query: { type: 'string' },
            roll_number: { type: 'string' },
            department_code: { type: 'string' },
            branch: { type: 'string' },
            year: { type: 'integer' },
            semester_number: { type: 'integer' },
            section: { type: 'string' },
            status: { type: 'string', enum: ['active', 'inactive', 'graduated'] },
          },
          required: ['student_query'],
        },
      },
      {
        type: 'function',
        name: 'deactivate_student',
        description: 'Stage soft-deactivating a student account (preserves academic records).',
        parameters: {
          type: 'object',
          properties: { student_query: { type: 'string' } },
          required: ['student_query'],
        },
      },
      {
        type: 'function',
        name: 'search_faculty',
        description: 'List faculty records, departments, and assigned subject workload.',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string' }, department_code: { type: 'string' } },
        },
      },
      {
        type: 'function',
        name: 'create_faculty',
        description: 'Stage creating a new faculty member record.',
        parameters: {
          type: 'object',
          properties: {
            full_name: { type: 'string' },
            email: { type: 'string' },
            employee_code: { type: 'string' },
            department_code: { type: 'string' },
            designation: { type: 'string' },
            specialization: { type: 'string' },
          },
          required: ['full_name', 'email', 'employee_code', 'department_code'],
        },
      },
      {
        type: 'function',
        name: 'update_faculty',
        description: 'Stage updating faculty department, designation, specialization, or status.',
        parameters: {
          type: 'object',
          properties: {
            faculty_query: { type: 'string' },
            department_code: { type: 'string' },
            designation: { type: 'string' },
            specialization: { type: 'string' },
            status: { type: 'string', enum: ['active', 'inactive'] },
          },
          required: ['faculty_query'],
        },
      },
      {
        type: 'function',
        name: 'deactivate_faculty',
        description: 'Stage soft-deactivating a faculty account.',
        parameters: {
          type: 'object',
          properties: { faculty_query: { type: 'string' } },
          required: ['faculty_query'],
        },
      },
      {
        type: 'function',
        name: 'assign_faculty',
        description: 'Stage assigning a faculty member to a subject, semester, and section.',
        parameters: {
          type: 'object',
          properties: {
            faculty_query: { type: 'string' },
            subject_code: { type: 'string' },
            semester_number: { type: 'integer' },
            section: { type: 'string' },
            can_enter_internal: { type: 'boolean' },
            can_enter_external: { type: 'boolean' },
          },
          required: ['faculty_query', 'subject_code'],
        },
      },
      {
        type: 'function',
        name: 'create_subject',
        description: 'Stage creating a new subject with code, credits, max marks, and department/semester assignment.',
        parameters: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name: { type: 'string' },
            department_code: { type: 'string' },
            semester_number: { type: 'integer' },
            credits: { type: 'number' },
            internal_max: { type: 'number' },
            external_max: { type: 'number' },
            pass_internal_min: { type: 'number' },
            pass_external_min: { type: 'number' },
            pass_total_min: { type: 'number' },
            subject_type: { type: 'string', enum: ['theory', 'lab', 'project'] },
          },
          required: ['code', 'name', 'department_code', 'semester_number', 'credits'],
        },
      },
      {
        type: 'function',
        name: 'update_subject',
        description: 'Stage updating subject code, name, credits, internal/external max marks, pass minimums, category, semester, or department.',
        parameters: {
          type: 'object',
          properties: {
            subject_code: { type: 'string' },
            new_code: { type: 'string' },
            name: { type: 'string' },
            department_code: { type: 'string' },
            semester_number: { type: 'integer' },
            credits: { type: 'number' },
            internal_max: { type: 'number' },
            external_max: { type: 'number' },
            pass_internal_min: { type: 'number' },
            pass_external_min: { type: 'number' },
            pass_total_min: { type: 'number' },
            subject_type: { type: 'string', enum: ['theory', 'lab', 'project'] },
          },
          required: ['subject_code'],
        },
      },
      {
        type: 'function',
        name: 'bulk_update_subject_credits',
        description: 'Stage updating credits or max marks for all subjects matching a semester number and/or department.',
        parameters: {
          type: 'object',
          properties: {
            semester_number: { type: 'integer' },
            department_code: { type: 'string' },
            credits: { type: 'number' },
            internal_max: { type: 'number' },
            external_max: { type: 'number' },
          },
        },
      },
      {
        type: 'function',
        name: 'delete_subject',
        description: 'Stage deleting a subject (blocked if published marks depend on it).',
        parameters: {
          type: 'object',
          properties: { subject_code: { type: 'string' } },
          required: ['subject_code'],
        },
      },
      {
        type: 'function',
        name: 'create_exam',
        description: 'Stage creating a new examination.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            semester_number: { type: 'integer' },
            exam_type: { type: 'string', enum: ['regular', 'supplementary'] },
            start_date: { type: 'string' },
            end_date: { type: 'string' },
            memo_prefix: { type: 'string' },
          },
          required: ['name', 'semester_number', 'start_date', 'end_date'],
        },
      },
      {
        type: 'function',
        name: 'update_exam',
        description: 'Stage updating an examination name, dates, semester, or type.',
        parameters: {
          type: 'object',
          properties: {
            exam_query: { type: 'string' },
            name: { type: 'string' },
            semester_number: { type: 'integer' },
            exam_type: { type: 'string', enum: ['regular', 'supplementary'] },
            start_date: { type: 'string' },
            end_date: { type: 'string' },
          },
          required: ['exam_query'],
        },
      },
      {
        type: 'function',
        name: 'cancel_exam',
        description: 'Stage cancelling an examination (requires elevated approval and reason).',
        parameters: {
          type: 'object',
          properties: { exam_query: { type: 'string' }, reason: { type: 'string' } },
          required: ['exam_query', 'reason'],
        },
      },
      {
        type: 'function',
        name: 'review_submission',
        description: 'Stage approving or returning submitted faculty marks for a subject.',
        parameters: {
          type: 'object',
          properties: {
            subject_code: { type: 'string' },
            exam_query: { type: 'string' },
            decision: { type: 'string', enum: ['approve', 'reject'] },
            remarks: { type: 'string' },
          },
          required: ['subject_code', 'decision'],
        },
      },
      {
        type: 'function',
        name: 'publish_results',
        description: 'Stage publishing or unpublishing/revoking examination results.',
        parameters: {
          type: 'object',
          properties: {
            exam_query: { type: 'string' },
            action: { type: 'string', enum: ['publish', 'revoke'] },
            reason: { type: 'string' },
          },
          required: ['exam_query', 'action'],
        },
      },
      {
        type: 'function',
        name: 'recalculate_results',
        description: 'Stage recalculating published SGPA/CGPA results for an examination.',
        parameters: {
          type: 'object',
          properties: { exam_query: { type: 'string' } },
          required: ['exam_query'],
        },
      },
      {
        type: 'function',
        name: 'find_backlogs',
        description: 'Generate a report of all students with failed subjects / backlogs.',
        parameters: {
          type: 'object',
          properties: { department_code: { type: 'string' } },
        },
      },
      {
        type: 'function',
        name: 'generate_reports',
        description: 'Generate real analytics reports (overall, department pass %, semester pass %, top performers, subject failures).',
        parameters: {
          type: 'object',
          properties: {
            report_type: {
              type: 'string',
              enum: ['overall', 'departments', 'semesters', 'top_performers', 'subject_failures'],
            },
            department_code: { type: 'string' },
          },
          required: ['report_type'],
        },
      },
      {
        type: 'function',
        name: 'manage_academic_structure',
        description: 'Stage creating an academic year, updating a semester, or creating/updating a department.',
        parameters: {
          type: 'object',
          properties: {
            entity: { type: 'string', enum: ['academic_year', 'semester', 'department'] },
            code: { type: 'string' },
            name: { type: 'string' },
            label: { type: 'string' },
            hod_name: { type: 'string' },
            semester_number: { type: 'integer' },
            start_date: { type: 'string' },
            end_date: { type: 'string' },
            is_current: { type: 'boolean' },
          },
          required: ['entity'],
        },
      },
      {
        type: 'function',
        name: 'update_grade_rule',
        description: 'Stage updating a grading scale rule (label, min/max %, grade points, pass flag).',
        parameters: {
          type: 'object',
          properties: {
            grade_code: { type: 'string' },
            label: { type: 'string' },
            min_percentage: { type: 'number' },
            max_percentage: { type: 'number' },
            grade_points: { type: 'number' },
            is_pass: { type: 'boolean' },
          },
          required: ['grade_code'],
        },
      },
      {
        type: 'function',
        name: 'update_institution_settings',
        description: 'Stage updating institution name, controller name, grading scale name, SGPA rounding decimals, or passing rules.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            short_name: { type: 'string' },
            affiliation: { type: 'string' },
            controller_name: { type: 'string' },
            grading_scale_name: { type: 'string' },
            sgpa_rounding_decimals: { type: 'integer' },
            allow_external_marks_by_faculty: { type: 'boolean' },
            pass_percentage_formula: { type: 'string', enum: ['total_and_component_min', 'total_only'] },
          },
        },
      },
      {
        type: 'function',
        name: 'create_notification',
        description: 'Stage broadcasting an announcement/notice to students, faculty, or everyone.',
        parameters: {
          type: 'object',
          properties: {
            target_role: { type: 'string', enum: ['all', 'student', 'faculty'] },
            title: { type: 'string' },
            message: { type: 'string' },
            category: { type: 'string', enum: ['announcement', 'result_published', 'memo_available', 'revaluation', 'correction'] },
          },
          required: ['target_role', 'title', 'message'],
        },
      }
    );
  }

  return base;
}

export function executeAgentTool(
  db: CampusDatabase,
  actor: ProfileRecord,
  toolName: string,
  args: Record<string, unknown>,
  acc: PlanAccumulator
): Record<string, unknown> {
  // === SHARED PROFILE ===
  if (toolName === 'update_own_profile') {
    const patch: { full_name?: string; phone?: string } = {};
    if (typeof args.full_name === 'string' && args.full_name.trim().length >= 2) {
      patch.full_name = args.full_name.trim();
      acc.changes.push({ id: createId('chg'), label: `Profile (${actor.identifier})`, field: 'Full Name', before: actor.full_name, after: patch.full_name });
    }
    if (typeof args.phone === 'string') {
      patch.phone = args.phone.trim();
      acc.changes.push({ id: createId('chg'), label: `Profile (${actor.identifier})`, field: 'Phone', before: actor.phone || '(empty)', after: patch.phone || '(empty)' });
    }
    if (Object.keys(patch).length === 0) return { error: 'Provide full_name or phone.' };
    acc.mutations.push({ kind: 'update_own_profile', profile_id: actor.id, patch });
    acc.operationTitle = 'Update Profile';
    acc.targetModule = 'Profile';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Update profile for ${actor.identifier}`);
    return { status: 'staged', fields: Object.keys(patch) };
  }

  // === STUDENT REVALUATION ===
  if (toolName === 'create_revaluation_request') {
    if (actor.role !== 'student') return { error: 'Only students submit revaluation requests.' };
    const stu = db.students.find((s) => s.profile_id === actor.id);
    const sub = findSubject(db, String(args.subject_code || ''));
    const reason = String(args.reason || '').trim();
    if (!stu || !sub || reason.length < 5) return { error: 'Provide a valid published subject code and reason (min 5 chars).' };
    const mark = db.marks.find((m) => m.student_id === stu.id && m.subject_id === sub.id && m.status === 'published');
    if (!mark) return { error: `No published mark found for ${sub.code}.` };
    acc.mutations.push({ kind: 'create_revaluation', student_id: stu.id, subject_id: sub.id, examination_id: mark.examination_id, reason });
    acc.changes.push({ id: createId('chg'), label: `${sub.code} — ${sub.name}`, field: 'Revaluation', before: 'None', after: `Pending (${reason})` });
    acc.operationTitle = 'Submit Revaluation Request';
    acc.targetModule = 'Results';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Request revaluation for ${sub.code}`);
    return { status: 'staged', subject: sub.code };
  }

  // === SGPA / CGPA ===
  if (toolName === 'calculate_sgpa_cgpa') {
    const stu =
      actor.role === 'student'
        ? db.students.find((s) => s.profile_id === actor.id)
        : findStudent(db, String(args.student_query || ''));
    if (!stu) return { error: 'Student not found.' };
    const prof = db.profiles.find((p) => p.id === stu.profile_id);
    const published = getStudentPublishedResults(db, stu.id);
    if (published.length === 0) return { student: stu.roll_number, name: prof?.full_name, message: 'No officially published results yet.' };
    const rows = published.map((r) => ({
      Semester: r.semester_label,
      Exam: r.examination_name,
      Credits: r.total_credits,
      Earned: r.earned_credits,
      SGPA: r.sgpa,
      CGPA: r.cumulative_cgpa,
      Backlogs: r.backlog_count,
      Status: r.pass_status,
    }));
    acc.reports.push({
      title: `SGPA / CGPA Summary — ${stu.roll_number} (${prof?.full_name ?? ''})`,
      columns: ['Semester', 'Exam', 'Credits', 'Earned', 'SGPA', 'CGPA', 'Backlogs', 'Status'],
      rows,
    });
    return { student: stu.roll_number, name: prof?.full_name, latest_cgpa: published[published.length - 1].cumulative_cgpa, semesters: rows };
  }

  // Block students from all remaining tools
  if (actor.role === 'student') {
    return { error: 'Students have read-only access to their own published records.' };
  }

  const fac = actor.role === 'faculty' ? db.faculty.find((f) => f.profile_id === actor.id) : null;
  const assignedSubIds =
    actor.role === 'faculty' && fac
      ? new Set(db.faculty_subject_assignments.filter((a) => a.faculty_id === fac.id).map((a) => a.subject_id))
      : null;

  // === SEARCH TOOLS ===
  if (toolName === 'search_students') {
    const q = String(args.query || '').trim().toLowerCase();
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    if (dept) acc.workingDepartment = dept.code;
    const year = typeof args.year === 'number' ? Math.round(args.year) : undefined;
    const section = typeof args.section === 'string' && args.section.trim() ? args.section.trim().toLowerCase() : undefined;
    const rows = db.students
      .filter((s) => {
        if (dept && s.department_id !== dept.id) return false;
        if (year && s.year !== year) return false;
        if (section && s.section.toLowerCase() !== section) return false;
        if (!q) return true;
        const p = db.profiles.find((pr) => pr.id === s.profile_id);
        return s.roll_number.toLowerCase().includes(q) || (p?.full_name.toLowerCase().includes(q) ?? false);
      })
      .slice(0, 40)
      .map((s) => {
        const p = db.profiles.find((pr) => pr.id === s.profile_id);
        const d = db.departments.find((dp) => dp.id === s.department_id);
        const sem = db.semesters.find((sm) => sm.id === s.current_semester_id);
        return {
          RollNo: s.roll_number,
          Name: p?.full_name ?? '',
          Dept: d?.code ?? '',
          Year: s.year,
          Semester: sem?.label ?? '',
          Section: s.section,
          Status: s.status,
        };
      });
    acc.reports.push({
      title: `Students (${rows.length} found)`,
      columns: ['RollNo', 'Name', 'Dept', 'Year', 'Semester', 'Section', 'Status'],
      rows,
    });
    return { count: rows.length, students: rows };
  }

  if (toolName === 'search_subjects') {
    const q = String(args.query || '').trim().toLowerCase();
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    const semNum = typeof args.semester_number === 'number' ? Math.round(args.semester_number) : undefined;
    const rows = db.subjects
      .filter((s) => !assignedSubIds || assignedSubIds.has(s.id))
      .filter((s) => (!dept || s.department_id === dept.id) && (!semNum || s.semester_number === semNum))
      .filter((s) => !q || s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
      .map((s) => ({
        Code: s.code,
        Name: s.name,
        Dept: db.departments.find((d) => d.id === s.department_id)?.code ?? '',
        Sem: s.semester_number,
        Credits: s.credits,
        InternalMax: s.internal_max,
        ExternalMax: s.external_max,
        Type: s.subject_type,
      }));
    return { count: rows.length, subjects: rows };
  }

  if (toolName === 'search_examinations') {
    const q = String(args.query || '').trim().toLowerCase();
    const exams = db.examinations
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.id.toLowerCase() === q)
      .map((e) => ({
        id: e.id,
        name: e.name,
        semester: db.semesters.find((s) => s.id === e.semester_id)?.label ?? '',
        status: e.status,
        type: e.exam_type,
        dates: `${e.start_date} to ${e.end_date}`,
      }));
    return { count: exams.length, examinations: exams };
  }

  if (toolName === 'search_marks') {
    const stu = typeof args.student_query === 'string' ? findStudent(db, args.student_query) : null;
    const sub = typeof args.subject_code === 'string' ? findSubject(db, args.subject_code) : null;
    const eq = typeof args.exam_query === 'string' ? args.exam_query.trim().toLowerCase() : '';
    const rows = db.marks
      .filter((m) => !assignedSubIds || assignedSubIds.has(m.subject_id))
      .filter((m) => (!stu || m.student_id === stu.id) && (!sub || m.subject_id === sub.id))
      .filter((m) => {
        if (!eq) return true;
        const ex = db.examinations.find((e) => e.id === m.examination_id);
        return ex?.name.toLowerCase().includes(eq) || ex?.id.toLowerCase() === eq;
      })
      .slice(0, 50)
      .map((m) => {
        const s = db.students.find((x) => x.id === m.student_id);
        const p = s ? db.profiles.find((pr) => pr.id === s.profile_id) : null;
        const sj = db.subjects.find((x) => x.id === m.subject_id);
        const ex = db.examinations.find((x) => x.id === m.examination_id);
        return {
          RollNo: s?.roll_number ?? '',
          Student: p?.full_name ?? '',
          Subject: sj?.code ?? '',
          Internal: m.internal_marks !== null ? `${m.internal_marks}/${sj?.internal_max ?? ''}` : '—',
          External: m.external_marks !== null ? `${m.external_marks}/${sj?.external_max ?? ''}` : '—',
          Total: m.total_marks ?? '—',
          Status: m.status,
          Exam: ex?.name ?? '',
        };
      });
    acc.reports.push({
      title: `Marks Records (${rows.length})`,
      columns: ['RollNo', 'Student', 'Subject', 'Internal', 'External', 'Total', 'Status', 'Exam'],
      rows,
    });
    return { count: rows.length, marks: rows };
  }

  if (toolName === 'find_mark_anomalies') {
    const mode = String(args.mode || 'missing');
    const subFilter = typeof args.subject_code === 'string' ? findSubject(db, args.subject_code) : null;
    const eq = typeof args.exam_query === 'string' ? args.exam_query.trim().toLowerCase() : '';
    const rows: Array<Record<string, string | number | null>> = [];

    for (const m of db.marks) {
      if (assignedSubIds && !assignedSubIds.has(m.subject_id)) continue;
      if (subFilter && m.subject_id !== subFilter.id) continue;
      const ex = db.examinations.find((e) => e.id === m.examination_id);
      if (eq && !ex?.name.toLowerCase().includes(eq)) continue;
      const sj = db.subjects.find((x) => x.id === m.subject_id);
      if (!sj) continue;
      const s = db.students.find((x) => x.id === m.student_id);
      const p = s ? db.profiles.find((pr) => pr.id === s.profile_id) : null;

      let include = false;
      let detail = '';
      if (mode === 'missing' && (m.internal_marks === null || m.external_marks === null)) {
        include = true;
        detail = m.internal_marks === null && m.external_marks === null ? 'Both missing' : m.internal_marks === null ? 'Internal missing' : 'External missing';
      } else if (
        mode === 'invalid' &&
        ((m.internal_marks !== null && (m.internal_marks < 0 || m.internal_marks > sj.internal_max)) ||
          (m.external_marks !== null && (m.external_marks < 0 || m.external_marks > sj.external_max)))
      ) {
        include = true;
        detail = 'Out of max bounds';
      } else if ((mode === 'failed' || mode === 'passed') && m.internal_marks !== null && m.external_marks !== null) {
        const ev = evaluateSubjectMark(sj, m.internal_marks, m.external_marks, db.grades, db.institution_settings);
        if ((mode === 'failed' && !ev.passed) || (mode === 'passed' && ev.passed)) {
          include = true;
          detail = ev.passed ? `${ev.grade} (${ev.total})` : ev.failReason || 'Failed';
        }
      }

      if (include) {
        rows.push({
          RollNo: s?.roll_number ?? '',
          Student: p?.full_name ?? '',
          Subject: `${sj.code}`,
          Internal: m.internal_marks ?? '—',
          External: m.external_marks ?? '—',
          Detail: detail,
        });
      }
    }
    acc.reports.push({
      title: `Marks Audit: ${mode.toUpperCase()} (${rows.length})`,
      columns: ['RollNo', 'Student', 'Subject', 'Internal', 'External', 'Detail'],
      rows,
    });
    return { mode, count: rows.length, rows: rows.slice(0, 40) };
  }

  // === MARKS MUTATIONS (FACULTY + ADMIN) ===
  if (toolName === 'update_marks') {
    const stu = findStudent(db, String(args.student_query || ''));
    if (!stu) return { error: `Student "${String(args.student_query || '')}" not found.` };
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!sub) return { error: `Subject "${String(args.subject_code || '')}" not found.` };
    const perm = getFacultyPermission(db, actor, sub.id, stu.section);
    if (!perm.allowed) return { error: `Not authorized to modify marks for ${sub.code} (Section ${stu.section}).` };
    const exam = findExamForSubject(db, sub.id, stu.id, typeof args.exam_query === 'string' ? args.exam_query : undefined);
    if (!exam) return { error: `No examination found for ${sub.code}.` };
    if (actor.role === 'faculty' && exam.status === 'published') {
      return { error: `${exam.name} is published. Only an administrator can modify published marks.` };
    }
    const existing = db.marks.find((m) => m.student_id === stu.id && m.subject_id === sub.id && m.examination_id === exam.id);
    const hasInt = typeof args.internal_marks === 'number' && !Number.isNaN(args.internal_marks);
    const hasExt = typeof args.external_marks === 'number' && !Number.isNaN(args.external_marks);
    if (!hasInt && !hasExt) return { error: 'Specify internal_marks and/or external_marks.' };
    if (hasInt && !perm.canEnterInternal) return { error: `No permission to update internal marks for ${sub.code}.` };
    if (hasExt && !perm.canEnterExternal) return { error: `No permission to update external marks for ${sub.code}.` };

    const nextInt = hasInt ? roundTo(Number(args.internal_marks), 2) : existing?.internal_marks ?? null;
    const nextExt = hasExt ? roundTo(Number(args.external_marks), 2) : existing?.external_marks ?? null;
    if (nextInt !== null && (nextInt < 0 || nextInt > sub.internal_max)) {
      return { error: `Internal marks for ${sub.code} must be 0–${sub.internal_max}.` };
    }
    if (nextExt !== null && (nextExt < 0 || nextExt > sub.external_max)) {
      return { error: `External marks for ${sub.code} must be 0–${sub.external_max}.` };
    }

    const p = db.profiles.find((pr) => pr.id === stu.profile_id);
    const label = `${stu.roll_number} (${p?.full_name ?? 'Student'}) · ${sub.code}`;
    if (hasInt) {
      acc.changes.push({ id: createId('chg'), label, field: 'Internal Marks', before: existing?.internal_marks != null ? `${existing.internal_marks}/${sub.internal_max}` : '—', after: `${nextInt}/${sub.internal_max}` });
    }
    if (hasExt) {
      acc.changes.push({ id: createId('chg'), label, field: 'External Marks', before: existing?.external_marks != null ? `${existing.external_marks}/${sub.external_max}` : '—', after: `${nextExt}/${sub.external_max}` });
    }
    const remarks = typeof args.remarks === 'string' ? args.remarks.trim() : undefined;
    acc.mutations.push(
      existing
        ? { kind: 'update_mark', mark_id: existing.id, student_id: stu.id, subject_id: sub.id, examination_id: exam.id, new_internal: nextInt, new_external: nextExt, remarks }
        : { kind: 'create_mark', student_id: stu.id, subject_id: sub.id, examination_id: exam.id, new_internal: nextInt, new_external: nextExt, remarks }
    );
    acc.operationTitle = 'Update Marks';
    acc.targetModule = 'Marks Management';
    acc.metadataRows.push({ key: 'Subject', value: `${sub.code} — ${sub.name}` }, { key: 'Examination', value: exam.name });
    escalateRisk(acc, existing?.status === 'published' ? 'elevated' : 'standard');
    acc.summaries.push(`Update marks for ${stu.roll_number} in ${sub.code}`);
    return { status: 'staged', student: stu.roll_number, subject: sub.code, exam: exam.name, internal: nextInt, external: nextExt };
  }

  if (toolName === 'bulk_update_marks') {
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!sub) return { error: 'Subject not found.' };
    const section = typeof args.section === 'string' && args.section.trim() ? args.section.trim() : undefined;
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    const year = typeof args.year === 'number' ? Math.round(args.year) : undefined;
    const perm = getFacultyPermission(db, actor, sub.id, section);
    if (!perm.allowed || !perm.canEnterInternal) return { error: `Not authorized to adjust internal marks for ${sub.code}.` };
    const exam = findExamForSubject(db, sub.id, undefined, typeof args.exam_query === 'string' ? args.exam_query : undefined);
    if (!exam) return { error: 'Examination not found.' };
    if (actor.role === 'faculty' && exam.status === 'published') return { error: 'Cannot bulk-modify published exam marks as faculty.' };

    const mode = args.mode === 'set' ? 'set' : 'delta';
    const val = Number(args.value);
    if (Number.isNaN(val)) return { error: 'Provide a valid numeric value.' };
    if (mode === 'set' && (val < 0 || val > sub.internal_max)) {
      return { error: `Value ${val} exceeds ${sub.code} internal maximum (${sub.internal_max}).` };
    }

    const targets = db.marks.filter((m) => {
      if (m.subject_id !== sub.id || m.examination_id !== exam.id) return false;
      const s = db.students.find((x) => x.id === m.student_id);
      if (!s) return false;
      if (dept && s.department_id !== dept.id) return false;
      if (year && s.year !== year) return false;
      if (section && s.section.toLowerCase() !== section.toLowerCase()) return false;
      return true;
    });
    if (targets.length === 0) return { error: `No matching student mark entries found for ${sub.code} in ${exam.name}.` };

    const remarks = typeof args.remarks === 'string' ? args.remarks.trim() : undefined;
    let stagedCount = 0;
    for (const m of targets) {
      const s = db.students.find((x) => x.id === m.student_id);
      const nextInt = roundTo(Math.max(0, Math.min(sub.internal_max, mode === 'set' ? val : (m.internal_marks ?? 0) + val)), 2);
      if (nextInt === m.internal_marks) continue;
      acc.mutations.push({ kind: 'update_mark', mark_id: m.id, student_id: m.student_id, subject_id: sub.id, examination_id: exam.id, new_internal: nextInt, new_external: m.external_marks, remarks });
      acc.changes.push({ id: createId('chg'), label: `${s?.roll_number ?? m.student_id} · ${sub.code}`, field: 'Internal Marks', before: m.internal_marks != null ? `${m.internal_marks}/${sub.internal_max}` : '—', after: `${nextInt}/${sub.internal_max}` });
      stagedCount++;
    }
    if (stagedCount === 0) return { status: 'no_change', message: 'All matching students already have those marks.' };
    acc.operationTitle = 'Bulk Internal Marks Update';
    acc.targetModule = 'Marks Management';
    acc.metadataRows.push({ key: 'Subject', value: `${sub.code} — ${sub.name}` }, { key: 'Max Internal', value: String(sub.internal_max) }, { key: 'Examination', value: exam.name });
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Bulk ${mode === 'set' ? `set internal marks to ${val}` : `adjust internal marks by ${val >= 0 ? '+' : ''}${val}`} for ${stagedCount} student(s) in ${sub.code}`);
    return { status: 'staged', affected_students: stagedCount, internal_max: sub.internal_max };
  }

  if (toolName === 'submit_subject_marks') {
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!sub) return { error: 'Subject not found.' };
    const perm = getFacultyPermission(db, actor, sub.id);
    if (!perm.allowed) return { error: `Not assigned to ${sub.code}.` };
    const exam = findExamForSubject(db, sub.id, undefined, typeof args.exam_query === 'string' ? args.exam_query : undefined);
    if (!exam) return { error: 'Examination not found.' };
    const targets = db.marks.filter((m) => m.subject_id === sub.id && m.examination_id === exam.id && (m.status === 'draft' || m.status === 'rejected'));
    if (targets.length === 0) return { error: `No draft or returned marks found for ${sub.code}.` };
    if (targets.some((m) => m.internal_marks === null)) return { error: 'Some students are missing internal marks. Enter them before submitting.' };
    acc.mutations.push({ kind: 'submit_subject_marks', subject_id: sub.id, examination_id: exam.id, mark_ids: targets.map((t) => t.id) });
    acc.changes.push({ id: createId('chg'), label: `${sub.code} — ${exam.name}`, field: `Status (${targets.length} students)`, before: targets[0].status, after: 'submitted' });
    acc.operationTitle = 'Submit Subject Marks';
    acc.targetModule = 'Marks Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Submit ${sub.code} marks for approval`);
    return { status: 'staged', count: targets.length };
  }

  // === ADMIN-ONLY TOOLS ===
  if (actor.role !== 'admin') {
    return { error: 'Administrator authorization is required for this operation.' };
  }

  if (toolName === 'create_student') {
    const dept = findDepartment(db, String(args.department_code || ''));
    if (!dept) return { error: 'Valid department_code required.' };
    const roll = String(args.roll_number || '').trim().toUpperCase();
    const email = String(args.email || '').trim().toLowerCase();
    const fullName = String(args.full_name || '').trim();
    if (roll.length < 3 || !email.includes('@') || fullName.length < 2) return { error: 'Provide full_name, valid email, and roll_number.' };
    if (db.profiles.some((p) => p.identifier.toLowerCase() === roll.toLowerCase() || p.email.toLowerCase() === email)) {
      return { error: 'A user with that roll number or email already exists.' };
    }
    const sem = findSemester(db, typeof args.semester_number === 'number' ? args.semester_number : undefined) || db.semesters.find((s) => s.is_current) || db.semesters[0];
    const year = typeof args.year === 'number' ? Math.max(1, Math.min(4, Math.round(args.year))) : 1;
    const section = String(args.section || 'A').trim().toUpperCase();
    const branch = String(args.branch || `B.E. ${dept.name}`).trim();
    const hall = String(args.hall_ticket_number || `HT${roll}`).trim().toUpperCase();
    acc.mutations.push({ kind: 'create_student', full_name: fullName, email, roll_number: roll, hall_ticket_number: hall, department_id: dept.id, branch, year, current_semester_id: sem.id, section });
    acc.changes.push({ id: createId('chg'), label: `${roll} — ${fullName}`, field: 'New Student', before: '—', after: `${dept.code} · Year ${year} · ${sem.label} · Sec ${section}` });
    acc.operationTitle = 'Add New Student';
    acc.targetModule = 'Student Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Add student ${roll} (${fullName})`);
    return { status: 'staged', roll_number: roll };
  }

  if (toolName === 'update_student') {
    const stu = findStudent(db, String(args.student_query || ''));
    if (!stu) return { error: 'Student not found.' };
    const patch: Extract<PlannedMutation, { kind: 'update_student' }>['patch'] = {};
    if (typeof args.roll_number === 'string' && args.roll_number.trim().length >= 3) {
      patch.roll_number = args.roll_number.trim().toUpperCase();
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Registration No.', before: stu.roll_number, after: patch.roll_number });
    }
    if (typeof args.department_code === 'string') {
      const d = findDepartment(db, args.department_code);
      if (!d) return { error: `Department "${args.department_code}" not found.` };
      patch.department_id = d.id;
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Department', before: db.departments.find((x) => x.id === stu.department_id)?.code ?? '', after: d.code });
    }
    if (typeof args.branch === 'string' && args.branch.trim()) {
      patch.branch = args.branch.trim();
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Branch', before: stu.branch, after: patch.branch });
    }
    if (typeof args.year === 'number') {
      patch.year = Math.max(1, Math.min(4, Math.round(args.year)));
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Year', before: String(stu.year), after: String(patch.year) });
    }
    if (typeof args.semester_number === 'number') {
      const targetSem = findSemester(db, Math.round(args.semester_number));
      if (!targetSem) return { error: `Semester ${args.semester_number} not found.` };
      patch.current_semester_id = targetSem.id;
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Semester', before: db.semesters.find((s) => s.id === stu.current_semester_id)?.label ?? '', after: targetSem.label });
    }
    if (typeof args.section === 'string' && args.section.trim()) {
      patch.section = args.section.trim().toUpperCase();
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Section', before: stu.section, after: patch.section });
    }
    if (args.status === 'active' || args.status === 'inactive' || args.status === 'graduated') {
      patch.status = args.status;
      acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Status', before: stu.status, after: patch.status });
    }
    if (Object.keys(patch).length === 0) return { error: 'No valid student updates provided.' };
    acc.mutations.push({ kind: 'update_student', student_id: stu.id, patch });
    acc.operationTitle = 'Update Student Details';
    acc.targetModule = 'Student Management';
    escalateRisk(acc, patch.status === 'inactive' ? 'elevated' : 'standard');
    acc.summaries.push(`Update student ${stu.roll_number}`);
    return { status: 'staged', student: stu.roll_number };
  }

  if (toolName === 'deactivate_student') {
    const stu = findStudent(db, String(args.student_query || ''));
    if (!stu) return { error: 'Student not found.' };
    acc.mutations.push({ kind: 'deactivate_student', student_id: stu.id });
    acc.changes.push({ id: createId('chg'), label: stu.roll_number, field: 'Account Status (Soft Delete)', before: stu.status, after: 'inactive' });
    acc.operationTitle = 'Deactivate Student Account';
    acc.targetModule = 'Student Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Deactivate student ${stu.roll_number}`);
    return { status: 'staged', student: stu.roll_number };
  }

  if (toolName === 'search_faculty') {
    const q = String(args.query || '').trim().toLowerCase();
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    const rows = db.faculty
      .filter((f) => !dept || f.department_id === dept.id)
      .filter((f) => {
        if (!q) return true;
        const p = db.profiles.find((pr) => pr.id === f.profile_id);
        return f.employee_code.toLowerCase().includes(q) || (p?.full_name.toLowerCase().includes(q) ?? false);
      })
      .map((f) => {
        const p = db.profiles.find((pr) => pr.id === f.profile_id);
        const d = db.departments.find((dp) => dp.id === f.department_id);
        const assignedCount = db.faculty_subject_assignments.filter((a) => a.faculty_id === f.id).length;
        return { Code: f.employee_code, Name: p?.full_name ?? '', Dept: d?.code ?? '', Designation: f.designation, Subjects: assignedCount, Status: f.status };
      });
    acc.reports.push({ title: `Faculty Workload (${rows.length})`, columns: ['Code', 'Name', 'Dept', 'Designation', 'Subjects', 'Status'], rows });
    return { count: rows.length, faculty: rows };
  }

  if (toolName === 'create_faculty') {
    const dept = findDepartment(db, String(args.department_code || ''));
    if (!dept) return { error: 'Valid department_code required.' };
    const code = String(args.employee_code || '').trim().toUpperCase();
    const email = String(args.email || '').trim().toLowerCase();
    const fullName = String(args.full_name || '').trim();
    if (code.length < 3 || !email.includes('@') || fullName.length < 2) return { error: 'Provide full_name, valid email, and employee_code.' };
    if (db.profiles.some((p) => p.identifier.toLowerCase() === code.toLowerCase() || p.email.toLowerCase() === email)) {
      return { error: 'A user with that employee code or email already exists.' };
    }
    acc.mutations.push({
      kind: 'create_faculty',
      full_name: fullName,
      email,
      employee_code: code,
      department_id: dept.id,
      designation: String(args.designation || 'Assistant Professor').trim(),
      specialization: String(args.specialization || 'Core Engineering').trim(),
    });
    acc.changes.push({ id: createId('chg'), label: `${code} — ${fullName}`, field: 'New Faculty', before: '—', after: `${dept.code} · ${String(args.designation || 'Assistant Professor')}` });
    acc.operationTitle = 'Add Faculty Member';
    acc.targetModule = 'Faculty Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Add faculty ${code} (${fullName})`);
    return { status: 'staged', employee_code: code };
  }

  if (toolName === 'update_faculty') {
    const f = findFaculty(db, String(args.faculty_query || ''));
    if (!f) return { error: 'Faculty member not found.' };
    const patch: Extract<PlannedMutation, { kind: 'update_faculty' }>['patch'] = {};
    if (typeof args.department_code === 'string') {
      const d = findDepartment(db, args.department_code);
      if (!d) return { error: 'Department not found.' };
      patch.department_id = d.id;
      acc.changes.push({ id: createId('chg'), label: f.employee_code, field: 'Department', before: db.departments.find((x) => x.id === f.department_id)?.code ?? '', after: d.code });
    }
    if (typeof args.designation === 'string' && args.designation.trim()) {
      patch.designation = args.designation.trim();
      acc.changes.push({ id: createId('chg'), label: f.employee_code, field: 'Designation', before: f.designation, after: patch.designation });
    }
    if (typeof args.specialization === 'string' && args.specialization.trim()) {
      patch.specialization = args.specialization.trim();
      acc.changes.push({ id: createId('chg'), label: f.employee_code, field: 'Specialization', before: f.specialization, after: patch.specialization });
    }
    if (args.status === 'active' || args.status === 'inactive') {
      patch.status = args.status;
      acc.changes.push({ id: createId('chg'), label: f.employee_code, field: 'Status', before: f.status, after: patch.status });
    }
    if (Object.keys(patch).length === 0) return { error: 'No faculty updates provided.' };
    acc.mutations.push({ kind: 'update_faculty', faculty_id: f.id, patch });
    acc.operationTitle = 'Update Faculty Details';
    acc.targetModule = 'Faculty Management';
    escalateRisk(acc, patch.status === 'inactive' ? 'elevated' : 'standard');
    acc.summaries.push(`Update faculty ${f.employee_code}`);
    return { status: 'staged', faculty: f.employee_code };
  }

  if (toolName === 'deactivate_faculty') {
    const f = findFaculty(db, String(args.faculty_query || ''));
    if (!f) return { error: 'Faculty member not found.' };
    acc.mutations.push({ kind: 'deactivate_faculty', faculty_id: f.id });
    acc.changes.push({ id: createId('chg'), label: f.employee_code, field: 'Account Status (Soft Delete)', before: f.status, after: 'inactive' });
    acc.operationTitle = 'Deactivate Faculty Account';
    acc.targetModule = 'Faculty Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Deactivate faculty ${f.employee_code}`);
    return { status: 'staged', faculty: f.employee_code };
  }

  if (toolName === 'assign_faculty') {
    const f = findFaculty(db, String(args.faculty_query || ''));
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!f || !sub) return { error: 'Valid faculty and subject code required.' };
    const sem = findSemester(db, typeof args.semester_number === 'number' ? args.semester_number : sub.semester_number) || db.semesters.find((s) => s.is_current) || db.semesters[0];
    const section = String(args.section || 'A').trim().toUpperCase();
    acc.mutations.push({
      kind: 'assign_faculty',
      faculty_id: f.id,
      subject_id: sub.id,
      semester_id: sem.id,
      section,
      can_enter_internal: args.can_enter_internal !== false,
      can_enter_external: args.can_enter_external !== false,
    });
    acc.changes.push({ id: createId('chg'), label: `${f.employee_code} → ${sub.code}`, field: 'Subject Assignment', before: 'Unassigned', after: `${sem.label} · Sec ${section}` });
    acc.operationTitle = 'Assign Faculty to Subject';
    acc.targetModule = 'Faculty Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Assign ${f.employee_code} to ${sub.code} (Sec ${section})`);
    return { status: 'staged', faculty: f.employee_code, subject: sub.code };
  }

  if (toolName === 'create_subject') {
    const dept = findDepartment(db, String(args.department_code || ''));
    if (!dept) return { error: 'Department not found. Create the department first or pick an existing one.' };
    const code = String(args.code || '').trim().toUpperCase();
    const name = String(args.name || '').trim();
    const semNum = Math.round(Number(args.semester_number));
    const credits = Number(args.credits);
    if (!code || !name || Number.isNaN(semNum) || Number.isNaN(credits)) {
      return { error: 'Provide code, name, department_code, semester_number, and credits.' };
    }
    if (db.subjects.some((s) => s.code.toLowerCase() === code.toLowerCase())) {
      return { error: `Subject code ${code} already exists.` };
    }
    const intMax = Number(args.internal_max ?? 40);
    const extMax = Number(args.external_max ?? 60);
    const passInt = Number(args.pass_internal_min ?? Math.round(intMax * 0.4));
    const passExt = Number(args.pass_external_min ?? Math.round(extMax * 0.4));
    const passTotal = Number(args.pass_total_min ?? Math.round((intMax + extMax) * 0.5));
    const subType = args.subject_type === 'lab' || args.subject_type === 'project' ? args.subject_type : 'theory';
    acc.mutations.push({
      kind: 'create_subject',
      code,
      name,
      department_id: dept.id,
      semester_number: semNum,
      credits,
      internal_max: intMax,
      external_max: extMax,
      pass_internal_min: passInt,
      pass_external_min: passExt,
      pass_total_min: passTotal,
      subject_type: subType,
    });
    acc.changes.push({ id: createId('chg'), label: `${code} — ${name}`, field: 'New Subject', before: '—', after: `${dept.code} · Sem ${semNum} · ${credits} cr (${intMax}/${extMax})` });
    acc.operationTitle = 'Create Subject';
    acc.targetModule = 'Subject Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Add subject ${code} — ${name}`);
    return { status: 'staged', code };
  }

  if (toolName === 'update_subject') {
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!sub) return { error: 'Subject not found.' };
    const patch: Extract<PlannedMutation, { kind: 'update_subject' }>['patch'] = {};
    if (typeof args.new_code === 'string' && args.new_code.trim()) {
      patch.code = args.new_code.trim().toUpperCase();
      acc.changes.push({ id: createId('chg'), label: sub.code, field: 'Subject Code', before: sub.code, after: patch.code });
    }
    if (typeof args.name === 'string' && args.name.trim()) {
      patch.name = args.name.trim();
      acc.changes.push({ id: createId('chg'), label: sub.code, field: 'Name', before: sub.name, after: patch.name });
    }
    if (typeof args.department_code === 'string') {
      const d = findDepartment(db, args.department_code);
      if (d) {
        patch.department_id = d.id;
        acc.changes.push({ id: createId('chg'), label: sub.code, field: 'Department', before: db.departments.find((x) => x.id === sub.department_id)?.code ?? '', after: d.code });
      }
    }
    for (const numField of ['semester_number', 'credits', 'internal_max', 'external_max', 'pass_internal_min', 'pass_external_min', 'pass_total_min'] as const) {
      if (typeof args[numField] === 'number' && !Number.isNaN(args[numField]) && Number(args[numField]) >= 0) {
        const v = Number(args[numField]);
        patch[numField] = v;
        acc.changes.push({ id: createId('chg'), label: sub.code, field: numField.replace(/_/g, ' '), before: String(sub[numField]), after: String(v) });
      }
    }
    if (args.subject_type === 'theory' || args.subject_type === 'lab' || args.subject_type === 'project') {
      patch.subject_type = args.subject_type;
      acc.changes.push({ id: createId('chg'), label: sub.code, field: 'Category', before: sub.subject_type, after: patch.subject_type });
    }
    if (Object.keys(patch).length === 0) return { error: 'No valid subject fields provided.' };
    acc.mutations.push({ kind: 'update_subject', subject_id: sub.id, patch });
    acc.operationTitle = 'Update Subject Configuration';
    acc.targetModule = 'Subject Management';
    escalateRisk(acc, patch.internal_max !== undefined || patch.external_max !== undefined || patch.credits !== undefined ? 'elevated' : 'standard');
    acc.summaries.push(`Update subject ${sub.code}`);
    return { status: 'staged', subject: sub.code };
  }

  if (toolName === 'bulk_update_subject_credits') {
    const semNum = typeof args.semester_number === 'number' ? Math.round(args.semester_number) : undefined;
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    if (!semNum && !dept) return { error: 'Specify semester_number and/or department_code to avoid ambiguous database-wide changes.' };
    const matched = db.subjects.filter((s) => (!semNum || s.semester_number === semNum) && (!dept || s.department_id === dept.id));
    if (matched.length === 0) return { error: 'No subjects matched those criteria.' };
    for (const s of matched) {
      const patch: Extract<PlannedMutation, { kind: 'update_subject' }>['patch'] = {};
      if (typeof args.credits === 'number') {
        patch.credits = Number(args.credits);
        acc.changes.push({ id: createId('chg'), label: `${s.code} — ${s.name}`, field: 'Credits', before: String(s.credits), after: String(patch.credits) });
      }
      if (typeof args.internal_max === 'number') {
        patch.internal_max = Number(args.internal_max);
        acc.changes.push({ id: createId('chg'), label: `${s.code} — ${s.name}`, field: 'Internal Max', before: String(s.internal_max), after: String(patch.internal_max) });
      }
      if (typeof args.external_max === 'number') {
        patch.external_max = Number(args.external_max);
        acc.changes.push({ id: createId('chg'), label: `${s.code} — ${s.name}`, field: 'External Max', before: String(s.external_max), after: String(patch.external_max) });
      }
      if (Object.keys(patch).length > 0) {
        acc.mutations.push({ kind: 'update_subject', subject_id: s.id, patch });
      }
    }
    acc.operationTitle = 'Bulk Update Subjects';
    acc.targetModule = 'Subject Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Bulk update ${matched.length} subject(s)`);
    return { status: 'staged', count: matched.length };
  }

  if (toolName === 'delete_subject') {
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!sub) return { error: 'Subject not found.' };
    if (db.marks.some((m) => m.subject_id === sub.id && m.status === 'published')) {
      return { error: `Cannot delete ${sub.code} because published results depend on it.` };
    }
    acc.mutations.push({ kind: 'delete_subject', subject_id: sub.id });
    acc.changes.push({ id: createId('chg'), label: `${sub.code} — ${sub.name}`, field: 'Subject Record', before: 'Active', after: 'Deleted' });
    acc.operationTitle = 'Delete Subject';
    acc.targetModule = 'Subject Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Delete subject ${sub.code}`);
    return { status: 'staged', code: sub.code };
  }

  if (toolName === 'create_exam') {
    const sem = findSemester(db, Math.round(Number(args.semester_number)));
    if (!sem) return { error: 'Semester not found.' };
    const name = String(args.name || '').trim();
    const startDate = String(args.start_date || '').trim();
    const endDate = String(args.end_date || '').trim();
    if (name.length < 3 || !startDate || !endDate) return { error: 'Provide name, start_date, and end_date.' };
    acc.mutations.push({
      kind: 'create_exam',
      name,
      academic_year_id: sem.academic_year_id,
      semester_id: sem.id,
      exam_type: args.exam_type === 'supplementary' ? 'supplementary' : 'regular',
      start_date: startDate,
      end_date: endDate,
      memo_prefix: String(args.memo_prefix || `CR-${new Date().getFullYear()}`).trim(),
    });
    acc.changes.push({ id: createId('chg'), label: name, field: 'New Examination', before: '—', after: `${sem.label} · ${startDate} to ${endDate}` });
    acc.operationTitle = 'Create Examination';
    acc.targetModule = 'Examination Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Create examination "${name}"`);
    return { status: 'staged', name };
  }

  if (toolName === 'update_exam') {
    const eq = String(args.exam_query || '').trim().toLowerCase();
    const exam = db.examinations.find((e) => e.id.toLowerCase() === eq || e.name.toLowerCase().includes(eq));
    if (!exam) return { error: 'Examination not found.' };
    const patch: Extract<PlannedMutation, { kind: 'update_exam' }>['patch'] = {};
    if (typeof args.name === 'string' && args.name.trim()) {
      patch.name = args.name.trim();
      acc.changes.push({ id: createId('chg'), label: exam.name, field: 'Name', before: exam.name, after: patch.name });
    }
    if (typeof args.start_date === 'string' && args.start_date.trim()) {
      patch.start_date = args.start_date.trim();
      acc.changes.push({ id: createId('chg'), label: exam.name, field: 'Start Date', before: exam.start_date, after: patch.start_date });
    }
    if (typeof args.end_date === 'string' && args.end_date.trim()) {
      patch.end_date = args.end_date.trim();
      acc.changes.push({ id: createId('chg'), label: exam.name, field: 'End Date', before: exam.end_date, after: patch.end_date });
    }
    if (typeof args.semester_number === 'number') {
      const targetSem = findSemester(db, Math.round(args.semester_number));
      if (targetSem) {
        patch.semester_id = targetSem.id;
        acc.changes.push({ id: createId('chg'), label: exam.name, field: 'Semester', before: db.semesters.find((s) => s.id === exam.semester_id)?.label ?? '', after: targetSem.label });
      }
    }
    if (args.exam_type === 'regular' || args.exam_type === 'supplementary') {
      patch.exam_type = args.exam_type;
      acc.changes.push({ id: createId('chg'), label: exam.name, field: 'Type', before: exam.exam_type, after: patch.exam_type });
    }
    if (Object.keys(patch).length === 0) return { error: 'No exam updates provided.' };
    acc.mutations.push({ kind: 'update_exam', examination_id: exam.id, patch });
    acc.operationTitle = 'Update Examination';
    acc.targetModule = 'Examination Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Update examination "${exam.name}"`);
    return { status: 'staged', exam: exam.name };
  }

  if (toolName === 'cancel_exam') {
    const eq = String(args.exam_query || '').trim().toLowerCase();
    const exam = db.examinations.find((e) => e.id.toLowerCase() === eq || e.name.toLowerCase().includes(eq));
    const reason = String(args.reason || '').trim();
    if (!exam) return { error: 'Examination not found.' };
    if (reason.length < 5) return { error: 'Provide a clear reason (min 5 characters).' };
    acc.mutations.push({ kind: 'cancel_exam', examination_id: exam.id, reason });
    acc.changes.push({ id: createId('chg'), label: exam.name, field: 'Examination Status', before: exam.status, after: 'revoked (cancelled)' });
    acc.operationTitle = 'Cancel Examination';
    acc.targetModule = 'Examination Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Cancel examination "${exam.name}"`);
    return { status: 'staged', exam: exam.name };
  }

  if (toolName === 'review_submission') {
    const sub = findSubject(db, String(args.subject_code || ''));
    if (!sub) return { error: 'Subject not found.' };
    const exam = findExamForSubject(db, sub.id, undefined, typeof args.exam_query === 'string' ? args.exam_query : undefined);
    if (!exam) return { error: 'Examination not found.' };
    const decision = args.decision === 'reject' ? 'reject' : 'approve';
    const remarks = String(args.remarks || '').trim();
    const count = db.marks.filter((m) => m.subject_id === sub.id && m.examination_id === exam.id && m.status !== 'published').length;
    if (count === 0) return { error: `No unpublished marks found for ${sub.code}.` };
    acc.mutations.push({ kind: 'review_submission', subject_id: sub.id, examination_id: exam.id, decision, remarks });
    acc.changes.push({ id: createId('chg'), label: `${sub.code} — ${exam.name}`, field: `Review (${count} marks)`, before: 'submitted / draft', after: decision === 'approve' ? 'approved' : 'rejected' });
    acc.operationTitle = decision === 'approve' ? 'Approve Subject Marks' : 'Return Subject Marks';
    acc.targetModule = 'Results Management';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`${decision === 'approve' ? 'Approve' : 'Return'} ${sub.code} marks`);
    return { status: 'staged', count };
  }

  if (toolName === 'publish_results') {
    const eq = String(args.exam_query || '').trim().toLowerCase();
    const exam = db.examinations.find((e) => e.id.toLowerCase() === eq || e.name.toLowerCase().includes(eq));
    if (!exam) return { error: 'Examination not found.' };
    const action = args.action === 'revoke' ? 'revoke' : 'publish';
    const reason = String(args.reason || '').trim();
    if (action === 'revoke' && reason.length < 5) return { error: 'A justification (min 5 chars) is required to unpublish/revoke results.' };
    acc.mutations.push({ kind: 'exam_status', examination_id: exam.id, action, reason });
    acc.changes.push({ id: createId('chg'), label: exam.name, field: 'Result Publication Status', before: exam.status, after: action === 'publish' ? 'published' : 'revoked' });
    acc.operationTitle = action === 'publish' ? 'Publish Examination Results' : 'Revoke Published Results';
    acc.targetModule = 'Results Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`${action === 'publish' ? 'Publish' : 'Revoke'} ${exam.name}`);
    return { status: 'staged', exam: exam.name, action };
  }

  if (toolName === 'recalculate_results') {
    const eq = String(args.exam_query || '').trim().toLowerCase();
    const exam = db.examinations.find((e) => e.id.toLowerCase() === eq || e.name.toLowerCase().includes(eq));
    if (!exam) return { error: 'Examination not found.' };
    acc.mutations.push({ kind: 'recalculate_results', examination_id: exam.id });
    acc.changes.push({ id: createId('chg'), label: exam.name, field: 'SGPA / CGPA Results', before: 'Current calculation', after: 'Recalculated with latest marks & rules' });
    acc.operationTitle = 'Recalculate Published Results';
    acc.targetModule = 'Results Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Recalculate results for ${exam.name}`);
    return { status: 'staged', exam: exam.name };
  }

  if (toolName === 'find_backlogs') {
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    const rows: Array<Record<string, string | number | null>> = [];
    for (const r of db.results.filter((x) => !x.is_revoked && x.backlog_count > 0)) {
      const stu = db.students.find((s) => s.id === r.student_id);
      if (!stu || (dept && stu.department_id !== dept.id)) continue;
      const p = db.profiles.find((pr) => pr.id === stu.profile_id);
      const sem = db.semesters.find((sm) => sm.id === r.semester_id);
      rows.push({
        RollNo: stu.roll_number,
        Name: p?.full_name ?? '',
        Dept: db.departments.find((d) => d.id === stu.department_id)?.code ?? '',
        Semester: sem?.label ?? '',
        Backlogs: r.backlog_count,
        SGPA: r.sgpa,
      });
    }
    acc.reports.push({ title: `Students with Backlogs (${rows.length})`, columns: ['RollNo', 'Name', 'Dept', 'Semester', 'Backlogs', 'SGPA'], rows });
    return { count: rows.length, backlogs: rows };
  }

  if (toolName === 'generate_reports') {
    const dept = findDepartment(db, typeof args.department_code === 'string' ? args.department_code : undefined);
    const analytics = buildAdminAnalytics(db, dept ? { department_id: dept.id } : undefined);
    const rt = String(args.report_type || 'overall');
    if (rt === 'departments') {
      const rows = analytics.departmentPass.map((d) => ({
        Department: d.department,
        Total: d.total,
        Passed: d.passed,
        Failed: Math.max(0, d.total - d.passed),
        PassPct: `${d.passPercentage}%`,
        AvgSGPA: d.avgSgpa,
      }));
      acc.reports.push({ title: 'Department-wise Pass Percentage', columns: ['Department', 'Total', 'Passed', 'Failed', 'PassPct', 'AvgSGPA'], rows });
      return { report_type: rt, rows };
    }
    if (rt === 'semesters') {
      const rows = analytics.examSummaries.map((e) => ({
        Exam: e.name,
        Semester: e.semester,
        Students: e.total_students,
        AvgSGPA: e.avg_sgpa ?? '—',
        PassPct: e.pass_percentage !== null ? `${e.pass_percentage}%` : '—',
      }));
      acc.reports.push({ title: 'Semester-wise Performance', columns: ['Exam', 'Semester', 'Students', 'AvgSGPA', 'PassPct'], rows });
      return { report_type: rt, rows };
    }
    if (rt === 'top_performers') {
      const latestByStudent = new Map<string, number>();
      for (const r of db.results.filter((x) => !x.is_revoked)) {
        const stu = db.students.find((s) => s.id === r.student_id);
        if (!stu || (dept && stu.department_id !== dept.id)) continue;
        latestByStudent.set(r.student_id, Math.max(latestByStudent.get(r.student_id) ?? 0, r.cumulative_cgpa));
      }
      const rows = Array.from(latestByStudent.entries())
        .map(([studentId, cgpa]) => {
          const stu = db.students.find((s) => s.id === studentId);
          const p = stu ? db.profiles.find((pr) => pr.id === stu.profile_id) : null;
          const d = stu ? db.departments.find((dp) => dp.id === stu.department_id) : null;
          return {
            RollNo: stu?.roll_number ?? studentId,
            Name: p?.full_name ?? '',
            Dept: d?.code ?? '',
            CGPA: roundTo(cgpa, db.institution_settings.sgpa_rounding_decimals),
          };
        })
        .sort((a, b) => b.CGPA - a.CGPA)
        .slice(0, 10)
        .map((row, idx) => ({ Rank: idx + 1, ...row }));
      acc.reports.push({ title: 'Top-Performing Students', columns: ['Rank', 'RollNo', 'Name', 'Dept', 'CGPA'], rows });
      return { report_type: rt, rows };
    }
    if (rt === 'subject_failures') {
      const rows = [...analytics.subjectPerformance]
        .sort((a, b) => a.passRate - b.passRate)
        .map((s) => ({ Code: s.code, Subject: s.name, Students: s.students, AvgScore: `${s.avgScore}%`, PassPct: `${s.passRate}%` }));
      acc.reports.push({ title: 'Subject-wise Pass & Failure Report', columns: ['Code', 'Subject', 'Students', 'AvgScore', 'PassPct'], rows });
      return { report_type: rt, rows };
    }
    const publishedResults = db.results.filter((r) => !r.is_revoked);
    const overallPass =
      publishedResults.length > 0
        ? roundTo((publishedResults.filter((r) => r.pass_status === 'PASS').length / publishedResults.length) * 100, 1)
        : 0;
    const overallRows = [
      { Metric: 'Active Students', Value: db.students.filter((s) => s.status === 'active').length },
      { Metric: 'Active Faculty', Value: db.faculty.filter((f) => f.status === 'active').length },
      { Metric: 'Published Exams', Value: db.examinations.filter((e) => e.status === 'published').length },
      { Metric: 'Overall Pass %', Value: `${overallPass}%` },
      { Metric: 'Pending Submissions', Value: db.marks.filter((m) => m.status === 'submitted').length },
      { Metric: 'Pending Revaluations', Value: db.result_correction_requests.filter((c) => c.status === 'pending').length },
    ];
    acc.reports.push({ title: 'Overall College Performance Report', columns: ['Metric', 'Value'], rows: overallRows });
    return { report_type: 'overall', summary: overallRows };
  }

  if (toolName === 'manage_academic_structure') {
    const entity = String(args.entity || '');
    if (entity === 'academic_year') {
      const code = String(args.code || '').trim();
      const label = String(args.label || `Academic Year ${code}`).trim();
      if (!code) return { error: 'Provide academic year code (e.g. 2026-27).' };
      acc.mutations.push({ kind: 'create_academic_year', code, label, is_current: Boolean(args.is_current) });
      acc.changes.push({ id: createId('chg'), label: code, field: 'New Academic Year', before: '—', after: `${label}${args.is_current ? ' (Current)' : ''}` });
      acc.operationTitle = 'Create Academic Year';
      acc.targetModule = 'Academic Management';
      escalateRisk(acc, 'standard');
      acc.summaries.push(`Create academic year ${code}`);
      return { status: 'staged', code };
    }
    if (entity === 'semester') {
      const sem = findSemester(db, typeof args.semester_number === 'number' ? args.semester_number : undefined);
      if (!sem) return { error: 'Semester not found.' };
      const patch: Extract<PlannedMutation, { kind: 'update_semester' }>['patch'] = {};
      if (typeof args.label === 'string' && args.label.trim()) {
        patch.label = args.label.trim();
        acc.changes.push({ id: createId('chg'), label: sem.label, field: 'Label', before: sem.label, after: patch.label });
      }
      if (typeof args.start_date === 'string' && args.start_date.trim()) {
        patch.start_date = args.start_date.trim();
        acc.changes.push({ id: createId('chg'), label: sem.label, field: 'Start Date', before: sem.start_date, after: patch.start_date });
      }
      if (typeof args.end_date === 'string' && args.end_date.trim()) {
        patch.end_date = args.end_date.trim();
        acc.changes.push({ id: createId('chg'), label: sem.label, field: 'End Date', before: sem.end_date, after: patch.end_date });
      }
      if (typeof args.is_current === 'boolean') {
        patch.is_current = args.is_current;
        acc.changes.push({ id: createId('chg'), label: sem.label, field: 'Current Semester', before: String(sem.is_current), after: String(patch.is_current) });
      }
      if (Object.keys(patch).length === 0) return { error: 'No semester updates provided.' };
      acc.mutations.push({ kind: 'update_semester', semester_id: sem.id, patch });
      acc.operationTitle = 'Update Semester';
      acc.targetModule = 'Academic Management';
      escalateRisk(acc, 'standard');
      acc.summaries.push(`Update ${sem.label}`);
      return { status: 'staged', semester: sem.label };
    }
    if (entity === 'department') {
      const code = String(args.code || '').trim().toUpperCase();
      const existing = findDepartment(db, code);
      if (existing) {
        const patch: Extract<PlannedMutation, { kind: 'update_department' }>['patch'] = {};
        if (typeof args.name === 'string' && args.name.trim()) {
          patch.name = args.name.trim();
          acc.changes.push({ id: createId('chg'), label: existing.code, field: 'Department Name', before: existing.name, after: patch.name });
        }
        if (typeof args.hod_name === 'string' && args.hod_name.trim()) {
          patch.hod_name = args.hod_name.trim();
          acc.changes.push({ id: createId('chg'), label: existing.code, field: 'HOD', before: existing.hod_name, after: patch.hod_name });
        }
        if (Object.keys(patch).length === 0) return { error: 'No department updates provided.' };
        acc.mutations.push({ kind: 'update_department', department_id: existing.id, patch });
        acc.summaries.push(`Update department ${existing.code}`);
      } else {
        const name = String(args.name || code).trim();
        if (!code || !name) return { error: 'Provide department code and name.' };
        acc.mutations.push({ kind: 'create_department', code, name, short_name: String(args.label || code).trim(), hod_name: String(args.hod_name || 'TBA').trim() });
        acc.changes.push({ id: createId('chg'), label: code, field: 'New Department', before: '—', after: name });
        acc.summaries.push(`Create department ${code} — ${name}`);
      }
      acc.operationTitle = existing ? 'Update Department' : 'Create Department';
      acc.targetModule = 'Academic Management';
      escalateRisk(acc, 'standard');
      return { status: 'staged', department: code };
    }
    return { error: 'Unsupported academic entity.' };
  }

  if (toolName === 'update_grade_rule') {
    const code = String(args.grade_code || '').trim().toLowerCase();
    const grd = db.grades.find((g) => g.code.toLowerCase() === code);
    if (!grd) return { error: `Grade "${String(args.grade_code || '')}" not found.` };
    const patch: Extract<PlannedMutation, { kind: 'update_grade_rule' }>['patch'] = {};
    for (const f of ['label', 'min_percentage', 'max_percentage', 'grade_points', 'is_pass'] as const) {
      if (args[f] !== undefined && args[f] !== null) {
        (patch as Record<string, unknown>)[f] = args[f];
        acc.changes.push({ id: createId('chg'), label: `Grade ${grd.code}`, field: f.replace(/_/g, ' '), before: String(grd[f]), after: String(args[f]) });
      }
    }
    if (Object.keys(patch).length === 0) return { error: 'No grade rule updates provided.' };
    acc.mutations.push({ kind: 'update_grade_rule', grade_id: grd.id, patch });
    acc.operationTitle = 'Update Grading Rule';
    acc.targetModule = 'Academic Management';
    escalateRisk(acc, 'elevated');
    acc.summaries.push(`Update grade rule ${grd.code}`);
    return { status: 'staged', grade: grd.code };
  }

  if (toolName === 'update_institution_settings') {
    const cur = db.institution_settings;
    const patch: Extract<PlannedMutation, { kind: 'update_institution_settings' }>['patch'] = {};
    for (const f of ['name', 'short_name', 'affiliation', 'controller_name', 'grading_scale_name', 'sgpa_rounding_decimals', 'allow_external_marks_by_faculty', 'pass_percentage_formula'] as const) {
      if (args[f] !== undefined && args[f] !== null) {
        if (f === 'sgpa_rounding_decimals') {
          const dec = Math.round(Number(args[f]));
          if (dec < 1 || dec > 3) return { error: 'sgpa_rounding_decimals must be 1, 2, or 3.' };
          patch.sgpa_rounding_decimals = dec;
        } else {
          (patch as Record<string, unknown>)[f] = args[f];
        }
        acc.changes.push({ id: createId('chg'), label: 'Institution Settings', field: f.replace(/_/g, ' '), before: String(cur[f]), after: String(patch[f] ?? args[f]) });
      }
    }
    if (Object.keys(patch).length === 0) return { error: 'No settings updates provided.' };
    acc.mutations.push({ kind: 'update_institution_settings', patch });
    acc.operationTitle = 'Update Academic Policy';
    acc.targetModule = 'Academic Management';
    escalateRisk(acc, patch.pass_percentage_formula || patch.sgpa_rounding_decimals ? 'elevated' : 'standard');
    acc.summaries.push('Update institution & grading settings');
    return { status: 'staged', patch };
  }

  if (toolName === 'create_notification') {
    const title = String(args.title || '').trim();
    const message = String(args.message || '').trim();
    const targetRole = args.target_role === 'student' || args.target_role === 'faculty' ? args.target_role : 'all';
    const validCats: NotificationCategory[] = ['announcement', 'result_published', 'memo_available', 'revaluation', 'correction'];
    const category = validCats.includes(args.category as NotificationCategory) ? (args.category as NotificationCategory) : 'announcement';
    if (title.length < 3 || message.length < 3) return { error: 'Provide both title and message.' };
    acc.mutations.push({ kind: 'create_notification', target_role: targetRole, title, message, category });
    acc.changes.push({ id: createId('chg'), label: `Broadcast (${targetRole})`, field: 'Notification', before: '—', after: `${title}: ${message}` });
    acc.operationTitle = 'Broadcast Announcement';
    acc.targetModule = 'Notifications';
    escalateRisk(acc, 'standard');
    acc.summaries.push(`Broadcast "${title}" to ${targetRole}`);
    return { status: 'staged', target_role: targetRole };
  }

  return { error: `Unknown tool: ${toolName}` };
}
