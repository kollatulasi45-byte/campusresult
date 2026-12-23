export type UserRole = 'student' | 'faculty' | 'admin';

export type ExamStatus = 'draft' | 'marks_entry' | 'review' | 'approved' | 'published' | 'revoked';

export type MarkStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'published';

export type CorrectionStatus = 'pending' | 'approved' | 'rejected';

export type NotificationCategory =
  | 'result_published'
  | 'memo_available'
  | 'revaluation'
  | 'correction'
  | 'announcement';

export interface Profile {
  id: string;
  email: string;
  identifier: string; // Student ID / Roll No or Faculty/Admin Employee Code
  full_name: string;
  role: UserRole;
  avatar_url: string;
  phone: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProfileRecord extends Profile {
  password_hash: string;
  password_salt: string;
  password_claimed?: boolean;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  short_name: string;
  hod_name: string;
  active: boolean;
}

export interface AcademicYear {
  id: string;
  code: string;
  label: string;
  is_current: boolean;
}

export interface Semester {
  id: string;
  academic_year_id: string;
  number: number;
  label: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface Subject {
  id: string;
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

export interface StudentRecord {
  id: string;
  profile_id: string;
  roll_number: string;
  hall_ticket_number: string;
  department_id: string;
  branch: string;
  year: number;
  current_semester_id: string;
  admission_year: number;
  section: string;
  status: 'active' | 'inactive' | 'graduated';
}

export interface FacultyRecord {
  id: string;
  profile_id: string;
  employee_code: string;
  department_id: string;
  designation: string;
  specialization: string;
  status: 'active' | 'inactive';
}

export interface Examination {
  id: string;
  name: string;
  academic_year_id: string;
  semester_id: string;
  exam_type: 'regular' | 'supplementary';
  start_date: string;
  end_date: string;
  status: ExamStatus;
  published_at: string | null;
  published_by_id: string | null;
  memo_prefix: string;
}

export interface FacultySubjectAssignment {
  id: string;
  faculty_id: string;
  subject_id: string;
  academic_year_id: string;
  semester_id: string;
  section: string;
  can_enter_internal: boolean;
  can_enter_external: boolean;
}

export interface StudentEnrollment {
  id: string;
  student_id: string;
  subject_id: string;
  academic_year_id: string;
  semester_id: string;
  examination_id: string;
}

export interface MarkRecord {
  id: string;
  student_id: string;
  subject_id: string;
  examination_id: string;
  internal_marks: number | null;
  external_marks: number | null;
  total_marks: number | null;
  status: MarkStatus;
  entered_by_faculty_id: string | null;
  submitted_at: string | null;
  approved_by_id: string | null;
  approved_at: string | null;
  remarks: string;
  updated_at: string;
}

export interface GradeRule {
  id: string;
  code: string;
  label: string;
  min_percentage: number;
  max_percentage: number;
  grade_points: number;
  is_pass: boolean;
  sort_order: number;
}

export interface ResultRecord {
  id: string;
  student_id: string;
  examination_id: string;
  semester_id: string;
  academic_year_id: string;
  total_credits: number;
  earned_credits: number;
  sgpa: number;
  cumulative_cgpa: number;
  backlog_count: number;
  pass_status: 'PASS' | 'FAIL';
  verification_code: string;
  published_at: string;
  published_by_id: string;
  is_revoked: boolean;
}

export interface NotificationRecord {
  id: string;
  user_profile_id: string | null;
  target_role: UserRole | 'all';
  title: string;
  message: string;
  category: NotificationCategory;
  related_exam_id: string | null;
  read_by: string[];
  created_at: string;
}

export interface ResultCorrectionRequest {
  id: string;
  student_id: string;
  subject_id: string;
  examination_id: string;
  requested_by_profile_id: string;
  current_internal: number | null;
  current_external: number | null;
  proposed_internal: number | null;
  proposed_external: number | null;
  reason: string;
  status: CorrectionStatus;
  admin_notes: string;
  reviewed_by_id: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface AuditLog {
  id: string;
  actor_profile_id: string;
  actor_name: string;
  actor_role: UserRole;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  before_snapshot: Record<string, unknown> | null;
  after_snapshot: Record<string, unknown> | null;
  created_at: string;
}

export interface InstitutionSettings {
  name: string;
  short_name: string;
  affiliation: string;
  address: string;
  grading_scale_name: string;
  sgpa_rounding_decimals: number;
  allow_external_marks_by_faculty: boolean;
  pass_percentage_formula: 'total_and_component_min' | 'total_only';
  controller_name: string;
}

export interface PasswordResetToken {
  token_hash: string;
  profile_id: string;
  expires_at: string;
  used: boolean;
}

// Enriched API response shapes
export interface AuthSessionUser {
  profile: Profile;
  student?: (StudentRecord & {
    department_name: string;
    department_code: string;
    current_semester_label: string;
    current_semester_number: number;
    academic_year_label: string;
  }) | null;
  faculty?: (FacultyRecord & {
    department_name: string;
    department_code: string;
  }) | null;
  institution: InstitutionSettings;
}

export interface ComputedSubjectResult {
  subject_id: string;
  subject_code: string;
  subject_name: string;
  subject_type: 'theory' | 'lab' | 'project';
  credits: number;
  internal_max: number;
  external_max: number;
  pass_internal_min: number;
  pass_external_min: number;
  pass_total_min: number;
  internal_marks: number;
  external_marks: number;
  total_marks: number;
  max_marks: number;
  percentage: number;
  grade: string;
  grade_label: string;
  grade_points: number;
  result_status: 'PASS' | 'FAIL';
  remarks: string;
  mark_id: string;
}

export interface PublishedSemesterResult {
  result_id: string;
  examination_id: string;
  examination_name: string;
  exam_type: 'regular' | 'supplementary';
  academic_year_id: string;
  academic_year_label: string;
  semester_id: string;
  semester_number: number;
  semester_label: string;
  total_credits: number;
  earned_credits: number;
  sgpa: number;
  cumulative_cgpa: number;
  backlog_count: number;
  pass_status: 'PASS' | 'FAIL';
  verification_code: string;
  published_at: string;
  percentage: number;
  subjects: ComputedSubjectResult[];
}

// =========================================================================
// AI AGENT COMMAND CENTER TABLES
// =========================================================================
export type AiRiskLevel = 'low' | 'standard' | 'elevated';

export type AiExecutionStage =
  | 'Understanding Command'
  | 'Fetching Records'
  | 'Validating Data'
  | 'Preparing Changes'
  | 'Awaiting Approval'
  | 'Executing Operation'
  | 'Verifying Database'
  | 'Completed';

export interface AiChangePreviewItem {
  id: string;
  label: string;
  field: string;
  before: string;
  after: string;
}

export interface AiReportTable {
  title: string;
  columns: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
}

export interface AiStoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  stages?: AiExecutionStage[];
  report?: AiReportTable | null;
  approval_id?: string | null;
  snapshot_id?: string | null;
}

export interface AiCommandConversation {
  id: string;
  owner_profile_id: string;
  owner_role: UserRole;
  title: string;
  working_department?: string | null;
  working_semester?: string | null;
  messages: AiStoredMessage[];
  created_at: string;
  updated_at: string;
}

export interface AiExecutionLog {
  id: string;
  conversation_id: string | null;
  actor_profile_id: string;
  actor_name: string;
  actor_role: UserRole;
  operation: string;
  target_module: string;
  summary: string;
  affected_count: number;
  risk_level: AiRiskLevel;
  status: 'awaiting_approval' | 'executed' | 'verified' | 'cancelled' | 'reverted' | 'failed';
  stages: AiExecutionStage[];
  approval_id: string | null;
  snapshot_id: string | null;
  error_message?: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface AiOperationApproval {
  id: string;
  conversation_id: string | null;
  actor_profile_id: string;
  actor_role: UserRole;
  operation_title: string;
  target_module: string;
  summary: string;
  risk_level: AiRiskLevel;
  requires_elevated_confirmation: boolean;
  metadata_rows: Array<{ key: string; value: string }>;
  changes: AiChangePreviewItem[];
  affected_count: number;
  mutations_json: string;
  status: 'pending' | 'executed' | 'cancelled' | 'expired';
  expires_at: string;
  created_at: string;
  resolved_at: string | null;
}

export interface AiChangeSnapshot {
  id: string;
  approval_id: string;
  actor_profile_id: string;
  actor_name: string;
  summary: string;
  affected_count: number;
  changes: AiChangePreviewItem[];
  ops_json: string;
  recompute_exam_ids: string[];
  verified: boolean;
  reverted: boolean;
  created_at: string;
  reverted_at: string | null;
}

