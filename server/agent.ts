import { GoogleGenAI } from '@google/genai';
import {
  addAuditLog,
  createId,
  recomputePublishedResultsForExam,
  saveDb,
  type CampusDatabase,
} from './db.ts';
import { generateTemporaryPassword, hashPassword } from './auth.ts';
import { evaluateSubjectMark, roundTo } from './calculations.ts';
import {
  buildAgentToolsForRole,
  executeAgentTool,
  findDepartment,
  findExamForSubject,
  findSemester,
  findStudent,
  findSubject,
  getFacultyPermission,
  type PlanAccumulator,
  type PlannedMutation,
} from './agentTools.ts';
import type {
  AiChangePreviewItem,
  AiChangeSnapshot,
  AiCommandConversation,
  AiExecutionLog,
  AiExecutionStage,
  AiOperationApproval,
  AiReportTable,
  ExamStatus,
  MarkStatus,
  ProfileRecord,
} from '../src/types/campus.ts';

interface UndoOp {
  type:
    | 'mark'
    | 'mark_created'
    | 'mark_status'
    | 'subject'
    | 'subject_created'
    | 'subject_deleted'
    | 'settings'
    | 'grade'
    | 'student'
    | 'student_created'
    | 'faculty'
    | 'faculty_created'
    | 'assignment_created'
    | 'exam'
    | 'exam_created'
    | 'academic_year_created'
    | 'semester'
    | 'department'
    | 'department_created'
    | 'notification_created'
    | 'profile'
    | 'revaluation_created';
  id: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

const PLAN_TTL_MS = 1000 * 60 * 30;

export interface AgentApprovalDTO {
  id: string;
  operation_title: string;
  target_module: string;
  summary: string;
  risk_level: 'low' | 'standard' | 'elevated';
  requires_elevated_confirmation: boolean;
  metadata_rows: Array<{ key: string; value: string }>;
  changes: AiChangePreviewItem[];
  affected_count: number;
  status: 'pending' | 'executed' | 'cancelled' | 'expired';
  expires_at: string;
}

export interface AgentSnapshotDTO {
  id: string;
  summary: string;
  affected_count: number;
  changes: AiChangePreviewItem[];
  verified: boolean;
  reverted: boolean;
  created_at: string;
  temporary_credentials?: Array<{ identifier: string; temporary_password: string }>;
}

export interface AgentCommandResult {
  conversation_id: string;
  conversation_title: string;
  reply: string;
  stages: AiExecutionStage[];
  report: AiReportTable | null;
  approval: AgentApprovalDTO | null;
  snapshot: AgentSnapshotDTO | null;
}

function toApprovalDTO(a: AiOperationApproval): AgentApprovalDTO {
  return {
    id: a.id,
    operation_title: a.operation_title,
    target_module: a.target_module,
    summary: a.summary,
    risk_level: a.risk_level,
    requires_elevated_confirmation: a.requires_elevated_confirmation,
    metadata_rows: a.metadata_rows,
    changes: a.changes,
    affected_count: a.affected_count,
    status: a.status,
    expires_at: a.expires_at,
  };
}

function toSnapshotDTO(s: AiChangeSnapshot, temporary_credentials?: Array<{ identifier: string; temporary_password: string }>): AgentSnapshotDTO {
  return {
    id: s.id,
    summary: s.summary,
    affected_count: s.affected_count,
    changes: s.changes,
    verified: s.verified,
    reverted: s.reverted,
    created_at: s.created_at,
    temporary_credentials,
  };
}

export function getOrCreateConversation(
  db: CampusDatabase,
  actor: ProfileRecord,
  conversationId?: string,
  seedTitle?: string
): AiCommandConversation {
  if (conversationId) {
    const found = db.ai_command_history.find(
      (c) => c.id === conversationId && c.owner_profile_id === actor.id
    );
    if (found) return found;
  }
  const now = new Date().toISOString();
  const conv: AiCommandConversation = {
    id: createId('conv'),
    owner_profile_id: actor.id,
    owner_role: actor.role,
    title: (seedTitle || 'New AI Command').slice(0, 64),
    working_department: null,
    working_semester: null,
    messages: [],
    created_at: now,
    updated_at: now,
  };
  db.ai_command_history.unshift(conv);
  return conv;
}

function persistApproval(
  db: CampusDatabase,
  actor: ProfileRecord,
  convId: string | null,
  acc: PlanAccumulator
): AiOperationApproval {
  const now = new Date().toISOString();
  const summary = Array.from(new Set(acc.summaries)).join('; ');
  const isElevated = acc.riskLevel === 'elevated' || acc.changes.length >= 3;
  const approval: AiOperationApproval = {
    id: createId('apr'),
    conversation_id: convId,
    actor_profile_id: actor.id,
    actor_role: actor.role,
    operation_title: acc.operationTitle || 'Database Operation',
    target_module: acc.targetModule || 'Academic Management',
    summary,
    risk_level: isElevated ? 'elevated' : acc.riskLevel === 'low' ? 'standard' : acc.riskLevel,
    requires_elevated_confirmation: isElevated,
    metadata_rows: acc.metadataRows,
    changes: acc.changes,
    affected_count: acc.changes.length,
    mutations_json: JSON.stringify(acc.mutations),
    status: 'pending',
    expires_at: new Date(Date.now() + PLAN_TTL_MS).toISOString(),
    created_at: now,
    resolved_at: null,
  };
  db.ai_operation_approvals.unshift(approval);

  const log: AiExecutionLog = {
    id: createId('log'),
    conversation_id: convId,
    actor_profile_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    operation: approval.operation_title,
    target_module: approval.target_module,
    summary: approval.summary,
    affected_count: approval.affected_count,
    risk_level: approval.risk_level,
    status: 'awaiting_approval',
    stages: ['Understanding Command', 'Fetching Records', 'Validating Data', 'Preparing Changes', 'Awaiting Approval'],
    approval_id: approval.id,
    snapshot_id: null,
    created_at: now,
    completed_at: null,
  };
  db.ai_execution_logs.unshift(log);
  saveDb(db);
  return approval;
}

export function applyApproval(
  db: CampusDatabase,
  actor: ProfileRecord,
  approvalId: string,
  elevatedConfirmed = false
): { snapshot: AgentSnapshotDTO; approval: AgentApprovalDTO } {
  const approval = db.ai_operation_approvals.find((a) => a.id === approvalId);
  if (!approval) throw new Error('Approval request not found.');
  if (approval.actor_profile_id !== actor.id || approval.actor_role !== actor.role) {
    throw new Error('You are not authorized to execute this approval.');
  }
  if (approval.status !== 'pending') {
    throw new Error(`This operation has already been ${approval.status}.`);
  }
  if (new Date(approval.expires_at).getTime() < Date.now()) {
    approval.status = 'expired';
    saveDb(db);
    throw new Error('This approval preview has expired. Please run the prompt again.');
  }
  if (approval.requires_elevated_confirmation && !elevatedConfirmed) {
    throw new Error('Please check the confirmation box acknowledging this high-impact / bulk change before executing.');
  }

  const mutations = JSON.parse(approval.mutations_json) as PlannedMutation[];
  const undoOps: UndoOp[] = [];
  const recomputeExams = new Set<string>();
  const temporaryCredentials: Array<{ identifier: string; temporary_password: string }> = [];
  const now = new Date().toISOString();

  // Transactional-style clone backup for rollback if any validation fails mid-execution
  const rollbackTables = {
    profiles: structuredClone(db.profiles),
    students: structuredClone(db.students),
    faculty: structuredClone(db.faculty),
    departments: structuredClone(db.departments),
    subjects: structuredClone(db.subjects),
    semesters: structuredClone(db.semesters),
    academic_years: structuredClone(db.academic_years),
    examinations: structuredClone(db.examinations),
    faculty_subject_assignments: structuredClone(db.faculty_subject_assignments),
    marks: structuredClone(db.marks),
    grades: structuredClone(db.grades),
    results: structuredClone(db.results),
    notifications: structuredClone(db.notifications),
    result_correction_requests: structuredClone(db.result_correction_requests),
    institution_settings: structuredClone(db.institution_settings),
  };

  try {
    for (const mut of mutations) {
      if (mut.kind === 'create_student') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const profileId = createId('prof');
        const studentId = createId('stu');
        const tempPass = generateTemporaryPassword(12);
        const { hash, salt } = hashPassword(tempPass);
        db.profiles.push({
          id: profileId,
          email: mut.email,
          identifier: mut.roll_number,
          full_name: mut.full_name,
          role: 'student',
          password_hash: hash,
          password_salt: salt,
          password_claimed: true,
          avatar_url: '',
          phone: '',
          active: true,
          created_at: now,
          updated_at: now,
        });
        db.students.push({
          id: studentId,
          profile_id: profileId,
          roll_number: mut.roll_number,
          hall_ticket_number: mut.hall_ticket_number,
          department_id: mut.department_id,
          branch: mut.branch,
          year: mut.year,
          current_semester_id: mut.current_semester_id,
          admission_year: new Date().getFullYear(),
          section: mut.section,
          status: 'active',
        });
        temporaryCredentials.push({ identifier: mut.roll_number, temporary_password: tempPass });
        undoOps.push({ type: 'student_created', id: studentId, before: {}, after: { profile_id: profileId } });
      } else if (mut.kind === 'update_student') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const st = db.students.find((x) => x.id === mut.student_id);
        if (!st) throw new Error('Target student record no longer exists.');
        const before = { ...st };
        Object.assign(st, mut.patch);
        if (mut.patch.roll_number) {
          const p = db.profiles.find((x) => x.id === st.profile_id);
          if (p) p.identifier = mut.patch.roll_number;
        }
        undoOps.push({ type: 'student', id: st.id, before, after: { ...st } });
      } else if (mut.kind === 'deactivate_student') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const st = db.students.find((x) => x.id === mut.student_id);
        if (!st) continue;
        const before = { ...st };
        st.status = 'inactive';
        const p = db.profiles.find((x) => x.id === st.profile_id);
        if (p) p.active = false;
        undoOps.push({ type: 'student', id: st.id, before, after: { ...st } });
      } else if (mut.kind === 'create_faculty') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const profileId = createId('prof');
        const facId = createId('fac');
        const tempPass = generateTemporaryPassword(12);
        const { hash, salt } = hashPassword(tempPass);
        db.profiles.push({
          id: profileId,
          email: mut.email,
          identifier: mut.employee_code,
          full_name: mut.full_name,
          role: 'faculty',
          password_hash: hash,
          password_salt: salt,
          password_claimed: true,
          avatar_url: '',
          phone: '',
          active: true,
          created_at: now,
          updated_at: now,
        });
        db.faculty.push({
          id: facId,
          profile_id: profileId,
          employee_code: mut.employee_code,
          department_id: mut.department_id,
          designation: mut.designation,
          specialization: mut.specialization,
          status: 'active',
        });
        temporaryCredentials.push({ identifier: mut.employee_code, temporary_password: tempPass });
        undoOps.push({ type: 'faculty_created', id: facId, before: {}, after: { profile_id: profileId } });
      } else if (mut.kind === 'update_faculty') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const f = db.faculty.find((x) => x.id === mut.faculty_id);
        if (!f) throw new Error('Faculty record no longer exists.');
        const before = { ...f };
        Object.assign(f, mut.patch);
        undoOps.push({ type: 'faculty', id: f.id, before, after: { ...f } });
      } else if (mut.kind === 'deactivate_faculty') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const f = db.faculty.find((x) => x.id === mut.faculty_id);
        if (!f) continue;
        const before = { ...f };
        f.status = 'inactive';
        const p = db.profiles.find((x) => x.id === f.profile_id);
        if (p) p.active = false;
        undoOps.push({ type: 'faculty', id: f.id, before, after: { ...f } });
      } else if (mut.kind === 'assign_faculty') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const sem = db.semesters.find((s) => s.id === mut.semester_id);
        const id = createId('fsa');
        db.faculty_subject_assignments.push({
          id,
          faculty_id: mut.faculty_id,
          subject_id: mut.subject_id,
          academic_year_id: sem?.academic_year_id ?? db.academic_years[0].id,
          semester_id: mut.semester_id,
          section: mut.section,
          can_enter_internal: mut.can_enter_internal,
          can_enter_external: mut.can_enter_external,
        });
        undoOps.push({ type: 'assignment_created', id, before: {}, after: {} });
      } else if (mut.kind === 'create_subject') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const id = createId('sub');
        db.subjects.push({
          id,
          code: mut.code,
          name: mut.name,
          department_id: mut.department_id,
          semester_number: mut.semester_number,
          credits: mut.credits,
          internal_max: mut.internal_max,
          external_max: mut.external_max,
          pass_internal_min: mut.pass_internal_min,
          pass_external_min: mut.pass_external_min,
          pass_total_min: mut.pass_total_min,
          subject_type: mut.subject_type,
        });
        undoOps.push({ type: 'subject_created', id, before: {}, after: {} });
      } else if (mut.kind === 'update_subject') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const s = db.subjects.find((x) => x.id === mut.subject_id);
        if (!s) throw new Error('Subject record no longer exists.');
        const before = { ...s };
        Object.assign(s, mut.patch);
        undoOps.push({ type: 'subject', id: s.id, before, after: { ...s } });
        for (const e of db.examinations.filter((ex) => ex.status === 'published')) recomputeExams.add(e.id);
      } else if (mut.kind === 'delete_subject') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const s = db.subjects.find((x) => x.id === mut.subject_id);
        if (!s) continue;
        undoOps.push({ type: 'subject_deleted', id: s.id, before: { ...s }, after: {} });
        db.subjects = db.subjects.filter((x) => x.id !== s.id);
      } else if (mut.kind === 'create_exam') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const id = createId('exm');
        db.examinations.push({
          id,
          name: mut.name,
          academic_year_id: mut.academic_year_id,
          semester_id: mut.semester_id,
          exam_type: mut.exam_type,
          start_date: mut.start_date,
          end_date: mut.end_date,
          status: 'marks_entry',
          published_at: null,
          published_by_id: null,
          memo_prefix: mut.memo_prefix,
        });
        undoOps.push({ type: 'exam_created', id, before: {}, after: {} });
      } else if (mut.kind === 'update_exam') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const e = db.examinations.find((x) => x.id === mut.examination_id);
        if (!e) throw new Error('Examination no longer exists.');
        const before = { ...e };
        Object.assign(e, mut.patch);
        undoOps.push({ type: 'exam', id: e.id, before, after: { ...e } });
      } else if (mut.kind === 'cancel_exam') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const e = db.examinations.find((x) => x.id === mut.examination_id);
        if (!e) throw new Error('Examination no longer exists.');
        const before = { status: e.status, published_at: e.published_at, published_by_id: e.published_by_id };
        e.status = 'revoked';
        for (const r of db.results.filter((x) => x.examination_id === e.id)) r.is_revoked = true;
        undoOps.push({ type: 'exam', id: e.id, before, after: { status: e.status, published_at: e.published_at, published_by_id: e.published_by_id } });
      } else if (mut.kind === 'update_mark') {
        const m = db.marks.find((x) => x.id === mut.mark_id);
        const sub = db.subjects.find((s) => s.id === mut.subject_id);
        if (!m || !sub) continue;
        const perm = getFacultyPermission(db, actor, sub.id);
        if (!perm.allowed) throw new Error(`Not authorized to update marks for ${sub.code}.`);
        if (mut.new_internal !== null && (mut.new_internal < 0 || mut.new_internal > sub.internal_max)) {
          throw new Error(`Internal mark out of range (0–${sub.internal_max}) for ${sub.code}.`);
        }
        if (mut.new_external !== null && (mut.new_external < 0 || mut.new_external > sub.external_max)) {
          throw new Error(`External mark out of range (0–${sub.external_max}) for ${sub.code}.`);
        }
        const before = { internal_marks: m.internal_marks, external_marks: m.external_marks, total_marks: m.total_marks, remarks: m.remarks };
        m.internal_marks = mut.new_internal;
        m.external_marks = mut.new_external;
        m.total_marks = m.internal_marks !== null && m.external_marks !== null ? roundTo(m.internal_marks + m.external_marks, 2) : null;
        if (mut.remarks) m.remarks = mut.remarks;
        m.updated_at = now;
        undoOps.push({ type: 'mark', id: m.id, before, after: { internal_marks: m.internal_marks, external_marks: m.external_marks, total_marks: m.total_marks, remarks: m.remarks } });
        if (m.status === 'published') recomputeExams.add(m.examination_id);
      } else if (mut.kind === 'create_mark') {
        const sub = db.subjects.find((s) => s.id === mut.subject_id);
        if (!sub) continue;
        const perm = getFacultyPermission(db, actor, sub.id);
        if (!perm.allowed) throw new Error(`Not authorized to create marks for ${sub.code}.`);
        const id = createId('mrk');
        db.marks.push({
          id,
          student_id: mut.student_id,
          subject_id: mut.subject_id,
          examination_id: mut.examination_id,
          internal_marks: mut.new_internal,
          external_marks: mut.new_external,
          total_marks: mut.new_internal !== null && mut.new_external !== null ? roundTo(mut.new_internal + mut.new_external, 2) : null,
          status: 'draft',
          entered_by_faculty_id: perm.facultyId,
          submitted_at: null,
          approved_by_id: null,
          approved_at: null,
          remarks: mut.remarks || '',
          updated_at: now,
        });
        undoOps.push({ type: 'mark_created', id, before: {}, after: {} });
      } else if (mut.kind === 'submit_subject_marks') {
        for (const mid of mut.mark_ids) {
          const m = db.marks.find((x) => x.id === mid);
          if (!m) continue;
          undoOps.push({ type: 'mark_status', id: m.id, before: { status: m.status, submitted_at: m.submitted_at }, after: { status: 'submitted', submitted_at: now } });
          m.status = 'submitted';
          m.submitted_at = now;
          m.updated_at = now;
        }
      } else if (mut.kind === 'review_submission') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const target: MarkStatus = mut.decision === 'approve' ? 'approved' : 'rejected';
        for (const m of db.marks.filter((x) => x.subject_id === mut.subject_id && x.examination_id === mut.examination_id && x.status !== 'published')) {
          undoOps.push({ type: 'mark_status', id: m.id, before: { status: m.status }, after: { status: target } });
          m.status = target;
          if (target === 'approved') {
            m.approved_by_id = actor.id;
            m.approved_at = now;
          }
          if (mut.remarks) m.remarks = mut.remarks;
          m.updated_at = now;
        }
      } else if (mut.kind === 'exam_status') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const ex = db.examinations.find((x) => x.id === mut.examination_id);
        if (!ex) throw new Error('Examination not found.');
        const before = { status: ex.status, published_at: ex.published_at, published_by_id: ex.published_by_id };
        if (mut.action === 'publish') {
          ex.status = 'published';
          ex.published_at = now;
          ex.published_by_id = actor.id;
          for (const m of db.marks.filter((x) => x.examination_id === ex.id && x.internal_marks !== null && x.external_marks !== null)) {
            undoOps.push({ type: 'mark_status', id: m.id, before: { status: m.status }, after: { status: 'published' } });
            m.status = 'published';
            const sub = db.subjects.find((s) => s.id === m.subject_id);
            if (sub && m.internal_marks !== null && m.external_marks !== null) {
              m.total_marks = evaluateSubjectMark(sub, m.internal_marks, m.external_marks, db.grades, db.institution_settings).total;
            }
            m.updated_at = now;
          }
          recomputeExams.add(ex.id);
        } else {
          ex.status = 'revoked' as ExamStatus;
          for (const m of db.marks.filter((x) => x.examination_id === ex.id && x.status === 'published')) {
            undoOps.push({ type: 'mark_status', id: m.id, before: { status: m.status }, after: { status: 'approved' } });
            m.status = 'approved';
            m.updated_at = now;
          }
          for (const r of db.results.filter((x) => x.examination_id === ex.id)) r.is_revoked = true;
        }
        undoOps.push({ type: 'exam', id: ex.id, before, after: { status: ex.status, published_at: ex.published_at, published_by_id: ex.published_by_id } });
      } else if (mut.kind === 'recalculate_results') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        recomputeExams.add(mut.examination_id);
      } else if (mut.kind === 'update_institution_settings') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const before = { ...db.institution_settings };
        Object.assign(db.institution_settings, mut.patch);
        undoOps.push({ type: 'settings', id: 'settings', before, after: { ...db.institution_settings } });
        for (const e of db.examinations.filter((ex) => ex.status === 'published')) recomputeExams.add(e.id);
      } else if (mut.kind === 'update_grade_rule') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const g = db.grades.find((x) => x.id === mut.grade_id);
        if (!g) continue;
        const before = { ...g };
        Object.assign(g, mut.patch);
        undoOps.push({ type: 'grade', id: g.id, before, after: { ...g } });
        for (const e of db.examinations.filter((ex) => ex.status === 'published')) recomputeExams.add(e.id);
      } else if (mut.kind === 'create_academic_year') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const id = createId('ay');
        if (mut.is_current) {
          for (const ay of db.academic_years) ay.is_current = false;
        }
        db.academic_years.push({ id, code: mut.code, label: mut.label, is_current: mut.is_current });
        undoOps.push({ type: 'academic_year_created', id, before: {}, after: {} });
      } else if (mut.kind === 'update_semester') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const s = db.semesters.find((x) => x.id === mut.semester_id);
        if (!s) continue;
        const before = { ...s };
        if (mut.patch.is_current) {
          for (const sem of db.semesters) sem.is_current = false;
        }
        Object.assign(s, mut.patch);
        undoOps.push({ type: 'semester', id: s.id, before, after: { ...s } });
      } else if (mut.kind === 'create_department') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const id = createId('dept');
        db.departments.push({ id, code: mut.code, name: mut.name, short_name: mut.short_name, hod_name: mut.hod_name, active: true });
        undoOps.push({ type: 'department_created', id, before: {}, after: {} });
      } else if (mut.kind === 'update_department') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const d = db.departments.find((x) => x.id === mut.department_id);
        if (!d) continue;
        const before = { ...d };
        Object.assign(d, mut.patch);
        undoOps.push({ type: 'department', id: d.id, before, after: { ...d } });
      } else if (mut.kind === 'create_notification') {
        if (actor.role !== 'admin') throw new Error('Admin role required.');
        const id = createId('notif');
        db.notifications.unshift({
          id,
          user_profile_id: null,
          target_role: mut.target_role,
          title: mut.title,
          message: mut.message,
          category: mut.category,
          related_exam_id: null,
          read_by: [],
          created_at: now,
        });
        undoOps.push({ type: 'notification_created', id, before: {}, after: {} });
      } else if (mut.kind === 'update_own_profile') {
        const p = db.profiles.find((x) => x.id === actor.id);
        if (!p) continue;
        const before = { full_name: p.full_name, phone: p.phone };
        if (mut.patch.full_name) p.full_name = mut.patch.full_name;
        if (mut.patch.phone !== undefined) p.phone = mut.patch.phone;
        p.updated_at = now;
        undoOps.push({ type: 'profile', id: p.id, before, after: { full_name: p.full_name, phone: p.phone } });
      } else if (mut.kind === 'create_revaluation') {
        const mark = db.marks.find((m) => m.student_id === mut.student_id && m.subject_id === mut.subject_id && m.examination_id === mut.examination_id);
        if (!mark) continue;
        const id = createId('corr');
        db.result_correction_requests.unshift({
          id,
          student_id: mut.student_id,
          subject_id: mut.subject_id,
          examination_id: mut.examination_id,
          requested_by_profile_id: actor.id,
          current_internal: mark.internal_marks,
          current_external: mark.external_marks,
          proposed_internal: mark.internal_marks,
          proposed_external: mark.external_marks,
          reason: mut.reason,
          status: 'pending',
          admin_notes: '',
          reviewed_by_id: null,
          created_at: now,
          reviewed_at: null,
        });
        undoOps.push({ type: 'revaluation_created', id, before: {}, after: {} });
      }
    }

    for (const examId of recomputeExams) {
      recomputePublishedResultsForExam(db, examId, actor.id);
    }

    // Post-execution verification: confirm database records actually reflect committed state
    let verified = true;
    for (const op of undoOps) {
      if (op.type === 'mark') {
        const m = db.marks.find((x) => x.id === op.id);
        if (!m || m.internal_marks !== op.after.internal_marks || m.external_marks !== op.after.external_marks) verified = false;
      } else if (op.type === 'subject') {
        const s = db.subjects.find((x) => x.id === op.id);
        if (!s || (op.after.internal_max !== undefined && s.internal_max !== op.after.internal_max)) verified = false;
      } else if (op.type === 'student') {
        const st = db.students.find((x) => x.id === op.id);
        if (!st || (op.after.status !== undefined && st.status !== op.after.status)) verified = false;
      }
    }

    if (!verified) {
      throw new Error('Post-execution database verification failed. All changes were rolled back safely.');
    }

    approval.status = 'executed';
    approval.resolved_at = now;

    const snapshot: AiChangeSnapshot = {
      id: createId('snap'),
      approval_id: approval.id,
      actor_profile_id: actor.id,
      actor_name: actor.full_name,
      summary: approval.summary,
      affected_count: approval.affected_count,
      changes: approval.changes,
      ops_json: JSON.stringify(undoOps),
      recompute_exam_ids: Array.from(recomputeExams),
      verified: true,
      reverted: false,
      created_at: now,
      reverted_at: null,
    };
    db.ai_change_snapshots.unshift(snapshot);

    const log = db.ai_execution_logs.find((l) => l.approval_id === approval.id);
    if (log) {
      log.status = 'verified';
      log.snapshot_id = snapshot.id;
      log.stages = [
        'Understanding Command',
        'Fetching Records',
        'Validating Data',
        'Preparing Changes',
        'Awaiting Approval',
        'Executing Operation',
        'Verifying Database',
        'Completed',
      ];
      log.completed_at = now;
    }

    if (approval.conversation_id) {
      const conv = db.ai_command_history.find((c) => c.id === approval.conversation_id);
      if (conv) {
        conv.messages.push({
          id: createId('msg'),
          role: 'assistant',
          content: `SUCCESS — Verified in database. ${approval.summary} (${approval.affected_count} record update(s)).${
            temporaryCredentials.length > 0
              ? `\nOne-time temporary password(s): ${temporaryCredentials.map((c) => `${c.identifier}: ${c.temporary_password}`).join(', ')}`
              : ''
          }`,
          created_at: now,
          stages: [
            'Understanding Command',
            'Fetching Records',
            'Validating Data',
            'Preparing Changes',
            'Awaiting Approval',
            'Executing Operation',
            'Verifying Database',
            'Completed',
          ],
          snapshot_id: snapshot.id,
        });
        conv.updated_at = now;
      }
    }

    addAuditLog(
      db,
      actor,
      'AI_AGENT_EXECUTED',
      approval.target_module.toLowerCase().replace(/\s+/g, '_'),
      approval.id,
      `AI Agent executed & verified: ${approval.summary} (${approval.affected_count} change(s)).`,
      { before: approval.changes.map((c) => ({ label: c.label, field: c.field, value: c.before })) },
      { after: approval.changes.map((c) => ({ label: c.label, field: c.field, value: c.after })) }
    );
    saveDb(db);

    return {
      snapshot: toSnapshotDTO(snapshot, temporaryCredentials.length > 0 ? temporaryCredentials : undefined),
      approval: toApprovalDTO(approval),
    };
  } catch (err) {
    // Rollback atomically to pre-execution table copies
    Object.assign(db, rollbackTables);
    const log = db.ai_execution_logs.find((l) => l.approval_id === approval.id);
    if (log) {
      log.status = 'failed';
      log.error_message = err instanceof Error ? err.message : 'Execution failed.';
      log.completed_at = new Date().toISOString();
    }
    saveDb(db);
    throw err;
  }
}

export function cancelApproval(db: CampusDatabase, actor: ProfileRecord, approvalId: string): boolean {
  const approval = db.ai_operation_approvals.find((a) => a.id === approvalId);
  if (!approval || approval.actor_profile_id !== actor.id || approval.status !== 'pending') return false;
  approval.status = 'cancelled';
  approval.resolved_at = new Date().toISOString();
  const log = db.ai_execution_logs.find((l) => l.approval_id === approval.id);
  if (log) {
    log.status = 'cancelled';
    log.completed_at = approval.resolved_at;
  }
  saveDb(db);
  return true;
}

export function revertSnapshot(db: CampusDatabase, actor: ProfileRecord, snapshotId: string): { summary: string } {
  const snap = db.ai_change_snapshots.find((s) => s.id === snapshotId);
  if (!snap || snap.reverted) throw new Error('Snapshot not found or already rolled back.');
  if (snap.actor_profile_id !== actor.id && actor.role !== 'admin') {
    throw new Error('You are not authorized to rollback this operation.');
  }

  const ops = JSON.parse(snap.ops_json) as UndoOp[];

  // Conflict check: warn if marks or subjects changed after this snapshot
  for (const op of ops) {
    if (op.type === 'mark') {
      const m = db.marks.find((x) => x.id === op.id);
      if (m && (m.internal_marks !== op.after.internal_marks || m.external_marks !== op.after.external_marks)) {
        throw new Error('Cannot automatically rollback because one or more marks were modified again after this change.');
      }
    }
  }

  for (const op of [...ops].reverse()) {
    if (op.type === 'mark') {
      const m = db.marks.find((x) => x.id === op.id);
      if (m) Object.assign(m, op.before);
    } else if (op.type === 'mark_created') {
      db.marks = db.marks.filter((x) => x.id !== op.id);
    } else if (op.type === 'mark_status') {
      const m = db.marks.find((x) => x.id === op.id);
      if (m) Object.assign(m, op.before);
    } else if (op.type === 'subject') {
      const s = db.subjects.find((x) => x.id === op.id);
      if (s) Object.assign(s, op.before);
    } else if (op.type === 'subject_created') {
      db.subjects = db.subjects.filter((x) => x.id !== op.id);
    } else if (op.type === 'subject_deleted') {
      db.subjects.push(op.before as unknown as typeof db.subjects[number]);
    } else if (op.type === 'settings') {
      Object.assign(db.institution_settings, op.before);
    } else if (op.type === 'grade') {
      const g = db.grades.find((x) => x.id === op.id);
      if (g) Object.assign(g, op.before);
    } else if (op.type === 'student') {
      const st = db.students.find((x) => x.id === op.id);
      if (st) {
        Object.assign(st, op.before);
        const p = db.profiles.find((x) => x.id === st.profile_id);
        if (p) {
          p.active = st.status === 'active';
          p.identifier = st.roll_number;
        }
      }
    } else if (op.type === 'student_created') {
      db.students = db.students.filter((x) => x.id !== op.id);
      if (typeof op.after.profile_id === 'string') {
        db.profiles = db.profiles.filter((p) => p.id !== op.after.profile_id);
      }
    } else if (op.type === 'faculty') {
      const f = db.faculty.find((x) => x.id === op.id);
      if (f) {
        Object.assign(f, op.before);
        const p = db.profiles.find((x) => x.id === f.profile_id);
        if (p) p.active = f.status === 'active';
      }
    } else if (op.type === 'faculty_created') {
      db.faculty = db.faculty.filter((x) => x.id !== op.id);
      if (typeof op.after.profile_id === 'string') {
        db.profiles = db.profiles.filter((p) => p.id !== op.after.profile_id);
      }
    } else if (op.type === 'assignment_created') {
      db.faculty_subject_assignments = db.faculty_subject_assignments.filter((x) => x.id !== op.id);
    } else if (op.type === 'exam') {
      const e = db.examinations.find((x) => x.id === op.id);
      if (e) {
        Object.assign(e, op.before);
        for (const r of db.results.filter((x) => x.examination_id === e.id)) r.is_revoked = e.status === 'revoked';
      }
    } else if (op.type === 'exam_created') {
      db.examinations = db.examinations.filter((x) => x.id !== op.id);
    } else if (op.type === 'academic_year_created') {
      db.academic_years = db.academic_years.filter((x) => x.id !== op.id);
    } else if (op.type === 'semester') {
      const s = db.semesters.find((x) => x.id === op.id);
      if (s) Object.assign(s, op.before);
    } else if (op.type === 'department') {
      const d = db.departments.find((x) => x.id === op.id);
      if (d) Object.assign(d, op.before);
    } else if (op.type === 'department_created') {
      db.departments = db.departments.filter((x) => x.id !== op.id);
    } else if (op.type === 'notification_created') {
      db.notifications = db.notifications.filter((x) => x.id !== op.id);
    } else if (op.type === 'profile') {
      const p = db.profiles.find((x) => x.id === op.id);
      if (p) Object.assign(p, op.before);
    } else if (op.type === 'revaluation_created') {
      db.result_correction_requests = db.result_correction_requests.filter((x) => x.id !== op.id);
    }
  }

  for (const examId of snap.recompute_exam_ids) {
    recomputePublishedResultsForExam(db, examId, actor.id);
  }

  snap.reverted = true;
  snap.reverted_at = new Date().toISOString();
  const log = db.ai_execution_logs.find((l) => l.snapshot_id === snap.id);
  if (log) log.status = 'reverted';
  addAuditLog(db, actor, 'AI_AGENT_ROLLBACK', 'ai_change_snapshot', snap.id, `Rolled back AI Agent change: ${snap.summary}`);
  saveDb(db);
  return { summary: snap.summary };
}

export function stageFileImportPlan(
  db: CampusDatabase,
  actor: ProfileRecord,
  conversationId: string | undefined,
  fileName: string,
  importType: 'marks' | 'students' | 'subjects',
  rows: Array<Record<string, unknown>>,
  subjectCode?: string
): AgentCommandResult {
  if (actor.role === 'student') {
    throw new Error('Students cannot import bulk files.');
  }
  if (importType !== 'marks' && actor.role !== 'admin') {
    throw new Error('Only administrators can import student or subject lists.');
  }

  const conv = getOrCreateConversation(db, actor, conversationId, `Import: ${fileName}`);
  const now = new Date().toISOString();
  const acc: PlanAccumulator = {
    changes: [],
    mutations: [],
    summaries: [],
    operationTitle: `Import ${importType} from ${fileName}`,
    targetModule: importType === 'marks' ? 'Marks Management' : importType === 'students' ? 'Student Management' : 'Subject Management',
    riskLevel: 'elevated',
    metadataRows: [
      { key: 'File', value: fileName },
      { key: 'Rows Scanned', value: String(rows.length) },
    ],
    reports: [],
  };

  const errors: string[] = [];

  if (importType === 'marks') {
    rows.forEach((r, idx) => {
      const roll = String(r.roll_number ?? r['Roll Number'] ?? r['Roll No'] ?? '').trim();
      const subQ = String(r.subject_code ?? r['Subject Code'] ?? subjectCode ?? '').trim();
      const intRaw = r.internal_marks ?? r['Internal'] ?? r['Internal Marks'];
      const extRaw = r.external_marks ?? r['External'] ?? r['External Marks'];
      const stu = findStudent(db, roll);
      const sub = findSubject(db, subQ);
      if (!stu || !sub) {
        errors.push(`Row ${idx + 2}: Unknown student "${roll}" or subject "${subQ}".`);
        return;
      }
      const perm = getFacultyPermission(db, actor, sub.id, stu.section);
      if (!perm.allowed) {
        errors.push(`Row ${idx + 2}: Not authorized for ${sub.code}.`);
        return;
      }
      const exam = findExamForSubject(db, sub.id, stu.id);
      if (!exam) {
        errors.push(`Row ${idx + 2}: No exam found for ${sub.code}.`);
        return;
      }
      const existing = db.marks.find((m) => m.student_id === stu.id && m.subject_id === sub.id && m.examination_id === exam.id);
      const intVal = intRaw !== '' && intRaw !== undefined && intRaw !== null ? Number(intRaw) : existing?.internal_marks ?? null;
      const extVal = extRaw !== '' && extRaw !== undefined && extRaw !== null ? Number(extRaw) : existing?.external_marks ?? null;
      if ((intVal !== null && (Number.isNaN(intVal) || intVal < 0 || intVal > sub.internal_max)) || (extVal !== null && (Number.isNaN(extVal) || extVal < 0 || extVal > sub.external_max))) {
        errors.push(`Row ${idx + 2}: Marks out of bounds for ${stu.roll_number} in ${sub.code}.`);
        return;
      }
      acc.mutations.push(
        existing
          ? { kind: 'update_mark', mark_id: existing.id, student_id: stu.id, subject_id: sub.id, examination_id: exam.id, new_internal: intVal, new_external: extVal }
          : { kind: 'create_mark', student_id: stu.id, subject_id: sub.id, examination_id: exam.id, new_internal: intVal, new_external: extVal }
      );
      acc.changes.push({
        id: createId('chg'),
        label: `${stu.roll_number} · ${sub.code}`,
        field: 'Marks (Int / Ext)',
        before: existing ? `${existing.internal_marks ?? '—'} / ${existing.external_marks ?? '—'}` : 'New',
        after: `${intVal ?? '—'} / ${extVal ?? '—'}`,
      });
    });
    acc.summaries.push(`Import ${acc.changes.length} marks row(s) from ${fileName}`);
  } else if (importType === 'students') {
    rows.forEach((r, idx) => {
      const roll = String(r.roll_number ?? r['Roll Number'] ?? '').trim().toUpperCase();
      const name = String(r.full_name ?? r['Name'] ?? r['Full Name'] ?? '').trim();
      const email = String(r.email ?? r['Email'] ?? '').trim().toLowerCase();
      const deptCode = String(r.department_code ?? r['Department'] ?? 'CSE').trim();
      const dept = findDepartment(db, deptCode);
      if (!roll || !name || !email.includes('@') || !dept) {
        errors.push(`Row ${idx + 2}: Missing/invalid roll number, name, email, or department.`);
        return;
      }
      if (db.profiles.some((p) => p.identifier.toLowerCase() === roll.toLowerCase() || p.email.toLowerCase() === email)) {
        errors.push(`Row ${idx + 2}: ${roll} / ${email} already exists (skipped).`);
        return;
      }
      const year = Math.max(1, Math.min(4, Number(r.year ?? r['Year'] ?? 1)));
      const sem = findSemester(db, Number(r.semester ?? r['Semester'] ?? 1)) || db.semesters.find((s) => s.is_current) || db.semesters[0];
      const section = String(r.section ?? r['Section'] ?? 'A').trim().toUpperCase();
      acc.mutations.push({
        kind: 'create_student',
        full_name: name,
        email,
        roll_number: roll,
        hall_ticket_number: String(r.hall_ticket_number ?? r['Hall Ticket'] ?? `HT${roll}`).trim().toUpperCase(),
        department_id: dept.id,
        branch: `B.E. ${dept.name}`,
        year,
        current_semester_id: sem.id,
        section,
      });
      acc.changes.push({ id: createId('chg'), label: `${roll} — ${name}`, field: 'Import Student', before: '—', after: `${dept.code} · Yr ${year} · Sec ${section}` });
    });
    acc.summaries.push(`Import ${acc.changes.length} new student(s) from ${fileName}`);
  } else {
    rows.forEach((r, idx) => {
      const code = String(r.code ?? r['Code'] ?? r['Subject Code'] ?? '').trim().toUpperCase();
      const name = String(r.name ?? r['Name'] ?? r['Subject Name'] ?? '').trim();
      const dept = findDepartment(db, String(r.department_code ?? r['Department'] ?? 'CSE'));
      if (!code || !name || !dept) {
        errors.push(`Row ${idx + 2}: Invalid subject code, name, or department.`);
        return;
      }
      if (db.subjects.some((s) => s.code.toLowerCase() === code.toLowerCase())) {
        errors.push(`Row ${idx + 2}: Subject ${code} already exists (skipped).`);
        return;
      }
      const semNum = Math.max(1, Math.min(8, Number(r.semester_number ?? r['Semester'] ?? 1)));
      const credits = Number(r.credits ?? r['Credits'] ?? 3);
      const intMax = Number(r.internal_max ?? r['Internal Max'] ?? 40);
      const extMax = Number(r.external_max ?? r['External Max'] ?? 60);
      acc.mutations.push({
        kind: 'create_subject',
        code,
        name,
        department_id: dept.id,
        semester_number: semNum,
        credits,
        internal_max: intMax,
        external_max: extMax,
        pass_internal_min: Math.round(intMax * 0.4),
        pass_external_min: Math.round(extMax * 0.4),
        pass_total_min: Math.round((intMax + extMax) * 0.5),
        subject_type: 'theory',
      });
      acc.changes.push({ id: createId('chg'), label: `${code} — ${name}`, field: 'Import Subject', before: '—', after: `${dept.code} · Sem ${semNum} · ${credits} cr` });
    });
    acc.summaries.push(`Import ${acc.changes.length} new subject(s) from ${fileName}`);
  }

  if (errors.length > 0) {
    acc.metadataRows.push({ key: 'Validation Warnings', value: `${errors.length} skipped` });
  }

  conv.messages.push({ id: createId('msg'), role: 'user', content: `Uploaded ${fileName} (${importType} import, ${rows.length} rows).`, created_at: now });

  if (acc.mutations.length === 0) {
    const reply = `No valid rows could be staged from ${fileName}.${errors.length ? `\n\nValidation issues:\n• ${errors.slice(0, 8).join('\n• ')}` : ''}`;
    conv.messages.push({ id: createId('msg'), role: 'assistant', content: reply, created_at: now, stages: ['Understanding Command', 'Fetching Records', 'Validating Data', 'Completed'] });
    conv.updated_at = now;
    saveDb(db);
    return {
      conversation_id: conv.id,
      conversation_title: conv.title,
      reply,
      stages: ['Understanding Command', 'Fetching Records', 'Validating Data', 'Completed'],
      report: null,
      approval: null,
      snapshot: null,
    };
  }

  const approval = persistApproval(db, actor, conv.id, acc);
  const reply = `Validated ${fileName}: ${acc.changes.length} row(s) ready to import${errors.length > 0 ? ` (${errors.length} skipped due to validation warnings)` : ''}.\nReview the preview below and confirm to execute.`;
  conv.messages.push({
    id: createId('msg'),
    role: 'assistant',
    content: reply,
    created_at: now,
    stages: ['Understanding Command', 'Fetching Records', 'Validating Data', 'Preparing Changes', 'Awaiting Approval'],
    approval_id: approval.id,
  });
  conv.updated_at = now;
  saveDb(db);

  return {
    conversation_id: conv.id,
    conversation_title: conv.title,
    reply,
    stages: ['Understanding Command', 'Fetching Records', 'Validating Data', 'Preparing Changes', 'Awaiting Approval'],
    report: null,
    approval: toApprovalDTO(approval),
    snapshot: null,
  };
}

export async function runAutonomousAgentCommand(
  db: CampusDatabase,
  actor: ProfileRecord,
  prompt: string,
  conversationId: string | undefined,
  authorizedContextJson: string,
  autoApply: boolean
): Promise<AgentCommandResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('The AI Agent is unavailable until an API key is configured in Settings > Secrets.');
  }

  const conv = getOrCreateConversation(db, actor, conversationId, prompt.trim());
  const now = new Date().toISOString();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const tools = buildAgentToolsForRole(actor.role);
  const systemInstruction = `You are CampusResults AI Agent, an autonomous, database-connected academic management assistant.

Signed-in user: ${actor.full_name} (ID: ${actor.identifier}, Role: ${actor.role}).
Session memory:
- Working department: ${conv.working_department || 'None'}
- Working semester: ${conv.working_semester || 'None'}

Strict Operational Rules:
1. Understand natural language variants accurately (e.g., "2nd year" = year 2, "AIML" / "CSE" / "ECE" / "ME" department names, "internal marks" updates).
2. Always call search_* tools to inspect LIVE database records before staging any change. Never rely solely on old chat messages for current values.
3. If essential parameters are missing (for example, adding a subject without credits/code, or an ambiguous command), ask a concise clarification question instead of guessing.
4. For any change/add/update/delete/publish/calculate request, call the matching tool(s). All mutations are staged into an approval preview with exact Before → After values.
5. Never invent marks, grades, or student records. If a tool returns an error (e.g. missing permission, department not found, out-of-range marks), explain it clearly and honestly.
6. Keep responses clear, crisp, and professional in plain text (no raw HTML).

LIVE AUTHORIZED CONTEXT (JSON):
${authorizedContextJson}`;

  // Build stateless input history from persisted conversation messages
  const conversation: Array<Record<string, unknown>> = [];
  for (const msg of conv.messages.slice(-10)) {
    conversation.push({
      type: msg.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: msg.content }],
    });
  }
  conversation.push({
    type: 'user_input',
    content: [{ type: 'text', text: prompt }],
  });

  const acc: PlanAccumulator = {
    changes: [],
    mutations: [],
    summaries: [],
    operationTitle: '',
    targetModule: 'Academic Management',
    riskLevel: 'low',
    metadataRows: [],
    reports: [],
  };

  let reply = '';
  let fetchedRecords = false;

  for (let iter = 0; iter < 5; iter++) {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: conversation as never,
      system_instruction: systemInstruction,
      tools,
      store: false,
    });

    const steps = interaction.steps ?? [];
    const calls = steps.filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
    );

    if (calls.length === 0) {
      reply = interaction.output_text?.trim() || '';
      break;
    }

    fetchedRecords = true;
    const resultSteps = calls.map((call) => {
      const output = executeAgentTool(db, actor, call.name, (call.arguments ?? {}) as Record<string, unknown>, acc);
      return {
        type: 'function_result' as const,
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(output),
      };
    });
    conversation.push(...steps, ...resultSteps);
    if (interaction.output_text?.trim()) reply = interaction.output_text.trim();
  }

  if (acc.workingDepartment) conv.working_department = acc.workingDepartment;
  if (acc.workingSemester) conv.working_semester = acc.workingSemester;

  conv.messages.push({ id: createId('msg'), role: 'user', content: prompt, created_at: now });

  const report = acc.reports.length > 0 ? acc.reports[acc.reports.length - 1] : null;
  let stages: AiExecutionStage[] = fetchedRecords
    ? ['Understanding Command', 'Fetching Records', 'Validating Data', 'Completed']
    : ['Understanding Command', 'Completed'];
  let approvalDto: AgentApprovalDTO | null = null;
  let snapshotDto: AgentSnapshotDTO | null = null;

  if (acc.mutations.length > 0 && acc.changes.length > 0) {
    const approval = persistApproval(db, actor, conv.id, acc);
    // Only auto-apply standard low-risk changes when Auto-Apply toggle is explicitly ON; elevated changes always require confirmation!
    if (autoApply && !approval.requires_elevated_confirmation) {
      const exec = applyApproval(db, actor, approval.id, false);
      approvalDto = exec.approval;
      snapshotDto = exec.snapshot;
      stages = [
        'Understanding Command',
        'Fetching Records',
        'Validating Data',
        'Preparing Changes',
        'Awaiting Approval',
        'Executing Operation',
        'Verifying Database',
        'Completed',
      ];
      if (!reply) {
        reply = `SUCCESS — Verified in database. ${approval.summary} (${approval.affected_count} record update(s)).`;
      }
    } else {
      approvalDto = toApprovalDTO(approval);
      stages = ['Understanding Command', 'Fetching Records', 'Validating Data', 'Preparing Changes', 'Awaiting Approval'];
      if (!reply) {
        reply = `Prepared execution plan: ${approval.summary} (${approval.affected_count} affected record(s)). Review the preview below and click Confirm and Execute.`;
      }
    }
  } else if (!reply) {
    reply = 'I need a bit more detail to execute that request. Please specify the exact student, subject, department, or value.';
  }

  conv.messages.push({
    id: createId('msg'),
    role: 'assistant',
    content: reply,
    created_at: new Date().toISOString(),
    stages,
    report,
    approval_id: approvalDto && approvalDto.status === 'pending' ? approvalDto.id : null,
    snapshot_id: snapshotDto ? snapshotDto.id : null,
  });
  conv.updated_at = new Date().toISOString();
  saveDb(db);

  return {
    conversation_id: conv.id,
    conversation_title: conv.title,
    reply,
    stages,
    report,
    approval: approvalDto,
    snapshot: snapshotDto,
  };
}
