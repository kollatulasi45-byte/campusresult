import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AcademicYear,
  AiChangeSnapshot,
  AiCommandConversation,
  AiExecutionLog,
  AiOperationApproval,
  AuditLog,
  Department,
  Examination,
  FacultyRecord,
  FacultySubjectAssignment,
  GradeRule,
  InstitutionSettings,
  MarkRecord,
  NotificationRecord,
  PasswordResetToken,
  ProfileRecord,
  ResultCorrectionRequest,
  ResultRecord,
  Semester,
  StudentEnrollment,
  StudentRecord,
  Subject,
  UserRole,
} from '../src/types/campus.ts';
import { hashPassword } from './auth.ts';
import {
  calculateCumulativeCgpa,
  calculateSemesterSgpa,
  generateVerificationCode,
  roundTo,
} from './calculations.ts';

export interface CampusDatabase {
  profiles: ProfileRecord[];
  students: StudentRecord[];
  faculty: FacultyRecord[];
  departments: Department[];
  subjects: Subject[];
  semesters: Semester[];
  academic_years: AcademicYear[];
  examinations: Examination[];
  faculty_subject_assignments: FacultySubjectAssignment[];
  student_enrollments: StudentEnrollment[];
  marks: MarkRecord[];
  grades: GradeRule[];
  results: ResultRecord[];
  notifications: NotificationRecord[];
  result_correction_requests: ResultCorrectionRequest[];
  audit_logs: AuditLog[];
  institution_settings: InstitutionSettings;
  password_reset_tokens: PasswordResetToken[];
  ai_command_history: AiCommandConversation[];
  ai_execution_logs: AiExecutionLog[];
  ai_operation_approvals: AiOperationApproval[];
  ai_change_snapshots: AiChangeSnapshot[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'campusresults-store.json');

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function makeProfile(
  id: string,
  email: string,
  identifier: string,
  fullName: string,
  role: UserRole,
  envPassword: string | undefined,
  avatarUrl: string,
  phone: string
): ProfileRecord {
  const configuredPassword = envPassword?.trim();
  const hasPassword = Boolean(configuredPassword && configuredPassword.length >= 6);
  const { hash, salt } = hasPassword
    ? hashPassword(configuredPassword!)
    : { hash: '', salt: '' };
  const now = '2026-01-10T09:00:00.000Z';
  return {
    id,
    email,
    identifier,
    full_name: fullName,
    role,
    password_hash: hash,
    password_salt: salt,
    password_claimed: hasPassword,
    avatar_url: avatarUrl,
    phone,
    active: true,
    created_at: now,
    updated_at: now,
  };
}

function buildSeedDatabase(): CampusDatabase {
  const settings: InstitutionSettings = {
    name: 'Vanguard Institute of Engineering & Technology',
    short_name: 'VIET',
    affiliation: 'Autonomous Engineering College · Affiliated to State Technical University',
    address: 'Knowledge Park Road, Tech Valley, Bengaluru 560064',
    grading_scale_name: '10-Point Choice Based Credit System (CBCS)',
    sgpa_rounding_decimals: 2,
    allow_external_marks_by_faculty: true,
    pass_percentage_formula: 'total_and_component_min',
    controller_name: 'Dr. Kavitha Nair',
  };

  const grades: GradeRule[] = [
    { id: 'grd_o', code: 'O', label: 'Outstanding', min_percentage: 90, max_percentage: 100, grade_points: 10, is_pass: true, sort_order: 1 },
    { id: 'grd_ap', code: 'A+', label: 'Excellent', min_percentage: 80, max_percentage: 89.99, grade_points: 9, is_pass: true, sort_order: 2 },
    { id: 'grd_a', code: 'A', label: 'Very Good', min_percentage: 70, max_percentage: 79.99, grade_points: 8, is_pass: true, sort_order: 3 },
    { id: 'grd_bp', code: 'B+', label: 'Good', min_percentage: 60, max_percentage: 69.99, grade_points: 7, is_pass: true, sort_order: 4 },
    { id: 'grd_b', code: 'B', label: 'Above Average', min_percentage: 55, max_percentage: 59.99, grade_points: 6, is_pass: true, sort_order: 5 },
    { id: 'grd_c', code: 'C', label: 'Average', min_percentage: 50, max_percentage: 54.99, grade_points: 5, is_pass: true, sort_order: 6 },
    { id: 'grd_f', code: 'F', label: 'Fail', min_percentage: 0, max_percentage: 49.99, grade_points: 0, is_pass: false, sort_order: 7 },
  ];

  const departments: Department[] = [
    { id: 'dept_cse', code: 'CSE', name: 'Computer Science & Engineering', short_name: 'Comp. Science', hod_name: 'Dr. S. Krishnan', active: true },
    { id: 'dept_ece', code: 'ECE', name: 'Electronics & Communication Engineering', short_name: 'Electronics', hod_name: 'Dr. Meera Iyer', active: true },
    { id: 'dept_me', code: 'ME', name: 'Mechanical Engineering', short_name: 'Mechanical', hod_name: 'Dr. Arvind Rao', active: true },
  ];

  const academic_years: AcademicYear[] = [
    { id: 'ay_2024', code: '2024-25', label: 'Academic Year 2024–25', is_current: false },
    { id: 'ay_2025', code: '2025-26', label: 'Academic Year 2025–26', is_current: true },
  ];

  const semesters: Semester[] = [
    { id: 'sem_2', academic_year_id: 'ay_2024', number: 2, label: 'Semester II', start_date: '2024-07-15', end_date: '2024-11-30', is_current: false },
    { id: 'sem_3', academic_year_id: 'ay_2024', number: 3, label: 'Semester III', start_date: '2024-12-10', end_date: '2025-04-30', is_current: false },
    { id: 'sem_4', academic_year_id: 'ay_2025', number: 4, label: 'Semester IV', start_date: '2025-07-14', end_date: '2025-11-28', is_current: false },
    { id: 'sem_5', academic_year_id: 'ay_2025', number: 5, label: 'Semester V', start_date: '2025-12-15', end_date: '2026-05-05', is_current: true },
  ];

  const studentAvatar = '/src/assets/images/student_avatar_profile_1798007464772.jpg';
  const facultyAvatar = '/src/assets/images/faculty_avatar_profile_1798007465336.jpg';
  const adminAvatar = '/src/assets/images/admin_avatar_profile_1798007461474.jpg';

  const adminEnv = process.env.ADMIN_PASSCODE?.trim() || undefined;
  const sampleEnv = process.env.INITIAL_SAMPLE_PASSCODE?.trim() || undefined;

  const profiles: ProfileRecord[] = [
    makeProfile('prof_adm_1', 'admin@campus.edu', 'ADM-001', 'Dr. Kavitha Nair', 'admin', adminEnv, adminAvatar, '+91 98450 11200'),
    makeProfile('prof_adm_2', 'kodetiraghavendra@gmail.com', 'ADM-002', 'Kodeti Raghavendra', 'admin', adminEnv, adminAvatar, ''),
    makeProfile('prof_fac_1', 'rajesh.kumar@campus.edu', 'FAC-CS-01', 'Dr. Rajesh Kumar', 'faculty', sampleEnv, facultyAvatar, '+91 98450 22310'),
    makeProfile('prof_fac_2', 'priya.nair@campus.edu', 'FAC-EC-02', 'Prof. Priya Menon', 'faculty', sampleEnv, '', '+91 98450 22345'),
    makeProfile('prof_fac_3', 'vikram.desai@campus.edu', 'FAC-ME-03', 'Prof. Vikram Desai', 'faculty', sampleEnv, '', '+91 98450 22398'),
    makeProfile('prof_stu_1', 'ananya.sharma@campus.edu', '22CS101', 'Ananya Sharma', 'student', sampleEnv, studentAvatar, '+91 99001 44101'),
    makeProfile('prof_stu_2', 'karthik.reddy@campus.edu', '22CS102', 'Karthik Reddy', 'student', sampleEnv, '', '+91 99001 44102'),
    makeProfile('prof_stu_3', 'divya.bhat@campus.edu', '22CS103', 'Divya Bhat', 'student', sampleEnv, '', '+91 99001 44103'),
    makeProfile('prof_stu_4', 'rohan.verma@campus.edu', '22CS104', 'Rohan Verma', 'student', sampleEnv, '', '+91 99001 44104'),
    makeProfile('prof_stu_5', 'sneha.patel@campus.edu', '22EC201', 'Sneha Patel', 'student', sampleEnv, '', '+91 99001 44201'),
    makeProfile('prof_stu_6', 'arjun.joshi@campus.edu', '22ME301', 'Arjun Joshi', 'student', sampleEnv, '', '+91 99001 44301'),
  ];

  const faculty: FacultyRecord[] = [
    { id: 'fac_1', profile_id: 'prof_fac_1', employee_code: 'FAC-CS-01', department_id: 'dept_cse', designation: 'Associate Professor', specialization: 'Algorithms & Database Systems', status: 'active' },
    { id: 'fac_2', profile_id: 'prof_fac_2', employee_code: 'FAC-EC-02', department_id: 'dept_ece', designation: 'Assistant Professor', specialization: 'VLSI & Digital Systems', status: 'active' },
    { id: 'fac_3', profile_id: 'prof_fac_3', employee_code: 'FAC-ME-03', department_id: 'dept_me', designation: 'Professor', specialization: 'Thermal Engineering & CAD', status: 'active' },
  ];

  const students: StudentRecord[] = [
    { id: 'stu_1', profile_id: 'prof_stu_1', roll_number: '22CS101', hall_ticket_number: '22VIET0101', department_id: 'dept_cse', branch: 'B.E. Computer Science & Engineering', year: 3, current_semester_id: 'sem_5', admission_year: 2022, section: 'A', status: 'active' },
    { id: 'stu_2', profile_id: 'prof_stu_2', roll_number: '22CS102', hall_ticket_number: '22VIET0102', department_id: 'dept_cse', branch: 'B.E. Computer Science & Engineering', year: 3, current_semester_id: 'sem_5', admission_year: 2022, section: 'A', status: 'active' },
    { id: 'stu_3', profile_id: 'prof_stu_3', roll_number: '22CS103', hall_ticket_number: '22VIET0103', department_id: 'dept_cse', branch: 'B.E. Computer Science & Engineering', year: 3, current_semester_id: 'sem_5', admission_year: 2022, section: 'A', status: 'active' },
    { id: 'stu_4', profile_id: 'prof_stu_4', roll_number: '22CS104', hall_ticket_number: '22VIET0104', department_id: 'dept_cse', branch: 'B.E. Computer Science & Engineering', year: 3, current_semester_id: 'sem_5', admission_year: 2022, section: 'A', status: 'active' },
    { id: 'stu_5', profile_id: 'prof_stu_5', roll_number: '22EC201', hall_ticket_number: '22VIET0201', department_id: 'dept_ece', branch: 'B.E. Electronics & Communication', year: 3, current_semester_id: 'sem_5', admission_year: 2022, section: 'A', status: 'active' },
    { id: 'stu_6', profile_id: 'prof_stu_6', roll_number: '22ME301', hall_ticket_number: '22VIET0301', department_id: 'dept_me', branch: 'B.E. Mechanical Engineering', year: 3, current_semester_id: 'sem_5', admission_year: 2022, section: 'A', status: 'active' },
  ];

  const subjects: Subject[] = [
    // CSE Sem 2
    { id: 'sub_cs201', code: 'CS201', name: 'Engineering Mathematics II', department_id: 'dept_cse', semester_number: 2, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs202', code: 'CS202', name: 'Programming in C', department_id: 'dept_cse', semester_number: 2, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs203', code: 'CS203', name: 'Digital Logic Design', department_id: 'dept_cse', semester_number: 2, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs204', code: 'CS204L', name: 'C Programming Laboratory', department_id: 'dept_cse', semester_number: 2, credits: 2, internal_max: 40, external_max: 60, pass_internal_min: 18, pass_external_min: 24, pass_total_min: 50, subject_type: 'lab' },
    // CSE Sem 3
    { id: 'sub_cs301', code: 'CS301', name: 'Data Structures & Algorithms', department_id: 'dept_cse', semester_number: 3, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs302', code: 'CS302', name: 'Discrete Mathematical Structures', department_id: 'dept_cse', semester_number: 3, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs303', code: 'CS303', name: 'Computer Organization', department_id: 'dept_cse', semester_number: 3, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs304', code: 'CS304', name: 'Object Oriented Programming', department_id: 'dept_cse', semester_number: 3, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs305', code: 'CS305L', name: 'Data Structures Laboratory', department_id: 'dept_cse', semester_number: 3, credits: 2, internal_max: 40, external_max: 60, pass_internal_min: 18, pass_external_min: 24, pass_total_min: 50, subject_type: 'lab' },
    // CSE Sem 4
    { id: 'sub_cs401', code: 'CS401', name: 'Operating Systems', department_id: 'dept_cse', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs402', code: 'CS402', name: 'Database Management Systems', department_id: 'dept_cse', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs403', code: 'CS403', name: 'Design & Analysis of Algorithms', department_id: 'dept_cse', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs404', code: 'CS404', name: 'Computer Networks', department_id: 'dept_cse', semester_number: 4, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs405', code: 'CS405L', name: 'DBMS & SQL Laboratory', department_id: 'dept_cse', semester_number: 4, credits: 2, internal_max: 40, external_max: 60, pass_internal_min: 18, pass_external_min: 24, pass_total_min: 50, subject_type: 'lab' },
    // CSE Sem 5 (current unpublished exam for Faculty marks entry & Admin publish workflow!)
    { id: 'sub_cs501', code: 'CS501', name: 'Software Engineering', department_id: 'dept_cse', semester_number: 5, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs502', code: 'CS502', name: 'Machine Learning Fundamentals', department_id: 'dept_cse', semester_number: 5, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_cs503', code: 'CS503', name: 'Compiler Design', department_id: 'dept_cse', semester_number: 5, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    // ECE Sem 4
    { id: 'sub_ec401', code: 'EC401', name: 'Signals & Systems', department_id: 'dept_ece', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_ec402', code: 'EC402', name: 'Analog Electronic Circuits', department_id: 'dept_ece', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_ec403', code: 'EC403', name: 'Microcontrollers & Embedded Systems', department_id: 'dept_ece', semester_number: 4, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    // ME Sem 4
    { id: 'sub_me401', code: 'ME401', name: 'Applied Thermodynamics', department_id: 'dept_me', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_me402', code: 'ME402', name: 'Fluid Mechanics', department_id: 'dept_me', semester_number: 4, credits: 4, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
    { id: 'sub_me403', code: 'ME403', name: 'Manufacturing Processes', department_id: 'dept_me', semester_number: 4, credits: 3, internal_max: 40, external_max: 60, pass_internal_min: 16, pass_external_min: 24, pass_total_min: 50, subject_type: 'theory' },
  ];

  const examinations: Examination[] = [
    {
      id: 'exam_s2_2024',
      name: 'Semester II End-Semester Examination',
      academic_year_id: 'ay_2024',
      semester_id: 'sem_2',
      exam_type: 'regular',
      start_date: '2024-11-05',
      end_date: '2024-11-22',
      status: 'published',
      published_at: '2024-12-12T10:00:00.000Z',
      published_by_id: 'prof_adm_1',
      memo_prefix: 'CR-2024',
    },
    {
      id: 'exam_s3_2025',
      name: 'Semester III End-Semester Examination',
      academic_year_id: 'ay_2024',
      semester_id: 'sem_3',
      exam_type: 'regular',
      start_date: '2025-04-08',
      end_date: '2025-04-26',
      status: 'published',
      published_at: '2025-05-18T11:30:00.000Z',
      published_by_id: 'prof_adm_1',
      memo_prefix: 'CR-2025',
    },
    {
      id: 'exam_s4_2025',
      name: 'Semester IV End-Semester Examination',
      academic_year_id: 'ay_2025',
      semester_id: 'sem_4',
      exam_type: 'regular',
      start_date: '2025-11-04',
      end_date: '2025-11-24',
      status: 'published',
      published_at: '2025-12-14T09:45:00.000Z',
      published_by_id: 'prof_adm_1',
      memo_prefix: 'CR-2025',
    },
    {
      id: 'exam_s5_2026',
      name: 'Semester V End-Semester Examination',
      academic_year_id: 'ay_2025',
      semester_id: 'sem_5',
      exam_type: 'regular',
      start_date: '2026-04-15',
      end_date: '2026-05-02',
      status: 'marks_entry',
      published_at: null,
      published_by_id: null,
      memo_prefix: 'CR-2026',
    },
  ];

  const faculty_subject_assignments: FacultySubjectAssignment[] = [
    { id: 'fsa_1', faculty_id: 'fac_1', subject_id: 'sub_cs501', academic_year_id: 'ay_2025', semester_id: 'sem_5', section: 'A', can_enter_internal: true, can_enter_external: true },
    { id: 'fsa_2', faculty_id: 'fac_1', subject_id: 'sub_cs502', academic_year_id: 'ay_2025', semester_id: 'sem_5', section: 'A', can_enter_internal: true, can_enter_external: true },
    { id: 'fsa_3', faculty_id: 'fac_1', subject_id: 'sub_cs503', academic_year_id: 'ay_2025', semester_id: 'sem_5', section: 'A', can_enter_internal: true, can_enter_external: false },
    { id: 'fsa_4', faculty_id: 'fac_2', subject_id: 'sub_ec401', academic_year_id: 'ay_2025', semester_id: 'sem_4', section: 'A', can_enter_internal: true, can_enter_external: true },
    { id: 'fsa_5', faculty_id: 'fac_3', subject_id: 'sub_me401', academic_year_id: 'ay_2025', semester_id: 'sem_4', section: 'A', can_enter_internal: true, can_enter_external: true },
  ];

  const student_enrollments: StudentEnrollment[] = [];
  const marks: MarkRecord[] = [];

  const addEnrollmentAndMark = (
    studentId: string,
    subjectId: string,
    examId: string,
    ayId: string,
    semId: string,
    internal: number | null,
    external: number | null,
    status: MarkRecord['status'],
    remarks = '',
    enteredBy: string | null = 'fac_1'
  ) => {
    student_enrollments.push({
      id: `enr_${studentId}_${subjectId}_${examId}`,
      student_id: studentId,
      subject_id: subjectId,
      academic_year_id: ayId,
      semester_id: semId,
      examination_id: examId,
    });
    const total = internal !== null && external !== null ? roundTo(internal + external, 2) : null;
    marks.push({
      id: `mrk_${studentId}_${subjectId}_${examId}`,
      student_id: studentId,
      subject_id: subjectId,
      examination_id: examId,
      internal_marks: internal,
      external_marks: external,
      total_marks: total,
      status,
      entered_by_faculty_id: enteredBy,
      submitted_at: status === 'draft' ? null : '2025-12-02T14:00:00.000Z',
      approved_by_id: status === 'approved' || status === 'published' ? 'prof_adm_1' : null,
      approved_at: status === 'approved' || status === 'published' ? '2025-12-10T10:00:00.000Z' : null,
      remarks,
      updated_at: '2025-12-12T10:00:00.000Z',
    });
  };

  // Ananya Sharma (stu_1): Sem 2 strong (8.77), Sem 3 stronger (9.19), Sem 4 slight dip (8.35) so AI Assistant explains why!
  addEnrollmentAndMark('stu_1', 'sub_cs201', 'exam_s2_2024', 'ay_2024', 'sem_2', 34, 49, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs202', 'exam_s2_2024', 'ay_2024', 'sem_2', 36, 52, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs203', 'exam_s2_2024', 'ay_2024', 'sem_2', 32, 46, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs204', 'exam_s2_2024', 'ay_2024', 'sem_2', 38, 54, 'published');

  addEnrollmentAndMark('stu_1', 'sub_cs301', 'exam_s3_2025', 'ay_2024', 'sem_3', 37, 54, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs302', 'exam_s3_2025', 'ay_2024', 'sem_3', 35, 50, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs303', 'exam_s3_2025', 'ay_2024', 'sem_3', 34, 48, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs304', 'exam_s3_2025', 'ay_2024', 'sem_3', 38, 53, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs305', 'exam_s3_2025', 'ay_2024', 'sem_3', 39, 55, 'published');

  addEnrollmentAndMark('stu_1', 'sub_cs401', 'exam_s4_2025', 'ay_2025', 'sem_4', 28, 39, 'published', 'Check Section B memory paging answers');
  addEnrollmentAndMark('stu_1', 'sub_cs402', 'exam_s4_2025', 'ay_2025', 'sem_4', 35, 50, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs403', 'exam_s4_2025', 'ay_2025', 'sem_4', 29, 38, 'published', 'Dynamic programming proofs lost marks');
  addEnrollmentAndMark('stu_1', 'sub_cs404', 'exam_s4_2025', 'ay_2025', 'sem_4', 33, 47, 'published');
  addEnrollmentAndMark('stu_1', 'sub_cs405', 'exam_s4_2025', 'ay_2025', 'sem_4', 38, 54, 'published');

  // Karthik Reddy (stu_2): Sem 3 & 4
  addEnrollmentAndMark('stu_2', 'sub_cs301', 'exam_s3_2025', 'ay_2024', 'sem_3', 31, 44, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs302', 'exam_s3_2025', 'ay_2024', 'sem_3', 30, 41, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs303', 'exam_s3_2025', 'ay_2024', 'sem_3', 33, 45, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs304', 'exam_s3_2025', 'ay_2024', 'sem_3', 34, 46, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs305', 'exam_s3_2025', 'ay_2024', 'sem_3', 36, 50, 'published');

  addEnrollmentAndMark('stu_2', 'sub_cs401', 'exam_s4_2025', 'ay_2025', 'sem_4', 34, 47, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs402', 'exam_s4_2025', 'ay_2025', 'sem_4', 36, 51, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs403', 'exam_s4_2025', 'ay_2025', 'sem_4', 33, 48, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs404', 'exam_s4_2025', 'ay_2025', 'sem_4', 35, 49, 'published');
  addEnrollmentAndMark('stu_2', 'sub_cs405', 'exam_s4_2025', 'ay_2025', 'sem_4', 37, 52, 'published');

  // Divya Bhat (stu_3): Sem 3 & 4 high performer
  addEnrollmentAndMark('stu_3', 'sub_cs301', 'exam_s3_2025', 'ay_2024', 'sem_3', 38, 55, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs302', 'exam_s3_2025', 'ay_2024', 'sem_3', 37, 54, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs303', 'exam_s3_2025', 'ay_2024', 'sem_3', 36, 52, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs304', 'exam_s3_2025', 'ay_2024', 'sem_3', 39, 55, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs305', 'exam_s3_2025', 'ay_2024', 'sem_3', 39, 57, 'published');

  addEnrollmentAndMark('stu_3', 'sub_cs401', 'exam_s4_2025', 'ay_2025', 'sem_4', 37, 54, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs402', 'exam_s4_2025', 'ay_2025', 'sem_4', 38, 56, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs403', 'exam_s4_2025', 'ay_2025', 'sem_4', 36, 54, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs404', 'exam_s4_2025', 'ay_2025', 'sem_4', 37, 53, 'published');
  addEnrollmentAndMark('stu_3', 'sub_cs405', 'exam_s4_2025', 'ay_2025', 'sem_4', 39, 56, 'published');

  // Rohan Verma (stu_4): 1 backlog in Sem 4 (CS403 external below minimum)
  addEnrollmentAndMark('stu_4', 'sub_cs301', 'exam_s3_2025', 'ay_2024', 'sem_3', 28, 36, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs302', 'exam_s3_2025', 'ay_2024', 'sem_3', 26, 33, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs303', 'exam_s3_2025', 'ay_2024', 'sem_3', 29, 38, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs304', 'exam_s3_2025', 'ay_2024', 'sem_3', 30, 40, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs305', 'exam_s3_2025', 'ay_2024', 'sem_3', 34, 44, 'published');

  addEnrollmentAndMark('stu_4', 'sub_cs401', 'exam_s4_2025', 'ay_2025', 'sem_4', 25, 34, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs402', 'exam_s4_2025', 'ay_2025', 'sem_4', 29, 38, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs403', 'exam_s4_2025', 'ay_2025', 'sem_4', 21, 19, 'published', 'Supplementary eligible');
  addEnrollmentAndMark('stu_4', 'sub_cs404', 'exam_s4_2025', 'ay_2025', 'sem_4', 26, 35, 'published');
  addEnrollmentAndMark('stu_4', 'sub_cs405', 'exam_s4_2025', 'ay_2025', 'sem_4', 33, 45, 'published');

  // Sneha Patel (ECE, stu_5) Sem 4
  addEnrollmentAndMark('stu_5', 'sub_ec401', 'exam_s4_2025', 'ay_2025', 'sem_4', 34, 49, 'published', '', 'fac_2');
  addEnrollmentAndMark('stu_5', 'sub_ec402', 'exam_s4_2025', 'ay_2025', 'sem_4', 31, 44, 'published', '', 'fac_2');
  addEnrollmentAndMark('stu_5', 'sub_ec403', 'exam_s4_2025', 'ay_2025', 'sem_4', 35, 51, 'published', '', 'fac_2');

  // Arjun Joshi (ME, stu_6) Sem 4
  addEnrollmentAndMark('stu_6', 'sub_me401', 'exam_s4_2025', 'ay_2025', 'sem_4', 29, 41, 'published', '', 'fac_3');
  addEnrollmentAndMark('stu_6', 'sub_me402', 'exam_s4_2025', 'ay_2025', 'sem_4', 32, 46, 'published', '', 'fac_3');
  addEnrollmentAndMark('stu_6', 'sub_me403', 'exam_s4_2025', 'ay_2025', 'sem_4', 34, 47, 'published', '', 'fac_3');

  // Current UNPUBLISHED Semester 5 enrollments for CSE students (for Faculty entry & Admin approval!)
  const cseStudents = ['stu_1', 'stu_2', 'stu_3', 'stu_4'];
  const s5Sample: Record<string, Record<string, [number | null, number | null, MarkRecord['status']]>> = {
    sub_cs501: {
      stu_1: [37, 52, 'submitted'],
      stu_2: [34, 48, 'submitted'],
      stu_3: [39, 55, 'submitted'],
      stu_4: [29, 40, 'submitted'],
    },
    sub_cs502: {
      stu_1: [36, 51, 'draft'],
      stu_2: [32, 44, 'draft'],
      stu_3: [38, 54, 'draft'],
      stu_4: [27, null, 'draft'],
    },
    sub_cs503: {
      stu_1: [35, null, 'draft'],
      stu_2: [30, null, 'draft'],
      stu_3: [37, null, 'draft'],
      stu_4: [25, null, 'draft'],
    },
  };
  for (const subId of Object.keys(s5Sample)) {
    for (const stuId of cseStudents) {
      const [intM, extM, status] = s5Sample[subId][stuId];
      addEnrollmentAndMark(stuId, subId, 'exam_s5_2026', 'ay_2025', 'sem_5', intM, extM, status, '', 'fac_1');
    }
  }

  // Compute OFFICIAL published results deterministically
  const results: ResultRecord[] = [];
  const publishedExams = examinations
    .filter((e) => e.status === 'published')
    .sort((a, b) => {
      const semA = semesters.find((s) => s.id === a.semester_id)?.number ?? 0;
      const semB = semesters.find((s) => s.id === b.semester_id)?.number ?? 0;
      return semA - semB;
    });

  for (const student of students) {
    const semHistory: Array<{ totalCredits: number; sgpa: number }> = [];
    for (const exam of publishedExams) {
      const sem = semesters.find((s) => s.id === exam.semester_id);
      if (!sem) continue;
      const stuMarks = marks.filter(
        (m) => m.student_id === student.id && m.examination_id === exam.id && m.status === 'published'
      );
      if (stuMarks.length === 0) continue;

      const items = stuMarks
        .map((mark) => {
          const subject = subjects.find((sub) => sub.id === mark.subject_id);
          return subject ? { subject, mark } : null;
        })
        .filter((x): x is { subject: Subject; mark: MarkRecord } => x !== null);

      const calc = calculateSemesterSgpa(items, grades, settings);
      semHistory.push({ totalCredits: calc.totalCredits, sgpa: calc.sgpa });
      const cumulativeCgpa = calculateCumulativeCgpa(semHistory, settings.sgpa_rounding_decimals);

      results.push({
        id: `res_${student.id}_${exam.id}`,
        student_id: student.id,
        examination_id: exam.id,
        semester_id: exam.semester_id,
        academic_year_id: exam.academic_year_id,
        total_credits: calc.totalCredits,
        earned_credits: calc.earnedCredits,
        sgpa: calc.sgpa,
        cumulative_cgpa: cumulativeCgpa,
        backlog_count: calc.backlogCount,
        pass_status: calc.passStatus,
        verification_code: generateVerificationCode(exam.memo_prefix, sem.number, student.roll_number, exam.id),
        published_at: exam.published_at || new Date().toISOString(),
        published_by_id: exam.published_by_id || 'prof_adm_1',
        is_revoked: false,
      });
    }
  }

  const notifications: NotificationRecord[] = [
    {
      id: 'notif_1',
      user_profile_id: null,
      target_role: 'student',
      title: 'Semester IV Official Results Published',
      message: 'Results for the Semester IV End-Semester Examination (2025–26) are now officially published. Digital marks memos are ready for download.',
      category: 'result_published',
      related_exam_id: 'exam_s4_2025',
      read_by: [],
      created_at: '2025-12-14T09:50:00.000Z',
    },
    {
      id: 'notif_2',
      user_profile_id: 'prof_stu_1',
      target_role: 'student',
      title: 'Digital Marks Memo Available',
      message: 'Your verified Semester IV marks memo with verification number is available in Results and Marks Memo view.',
      category: 'memo_available',
      related_exam_id: 'exam_s4_2025',
      read_by: [],
      created_at: '2025-12-14T10:15:00.000Z',
    },
    {
      id: 'notif_3',
      user_profile_id: null,
      target_role: 'faculty',
      title: 'Semester V Marks Submission Deadline',
      message: 'Please complete internal and authorized external marks entry for Semester V courses before admin review closes.',
      category: 'announcement',
      related_exam_id: 'exam_s5_2026',
      read_by: [],
      created_at: '2026-04-28T08:30:00.000Z',
    },
    {
      id: 'notif_4',
      user_profile_id: null,
      target_role: 'admin',
      title: 'Pending Approval: CS501 Software Engineering',
      message: 'Dr. Rajesh Kumar submitted marks for CS501 (4 students) awaiting validation and approval.',
      category: 'correction',
      related_exam_id: 'exam_s5_2026',
      read_by: [],
      created_at: '2026-04-29T11:20:00.000Z',
    },
    {
      id: 'notif_5',
      user_profile_id: 'prof_stu_4',
      target_role: 'student',
      title: 'Supplementary Registration Notice',
      message: 'Students with backlog subjects from Semester IV may submit supplementary examination applications before the deadline.',
      category: 'revaluation',
      related_exam_id: 'exam_s4_2025',
      read_by: [],
      created_at: '2025-12-18T14:00:00.000Z',
    },
  ];

  const result_correction_requests: ResultCorrectionRequest[] = [
    {
      id: 'corr_1',
      student_id: 'stu_1',
      subject_id: 'sub_cs401',
      examination_id: 'exam_s4_2025',
      requested_by_profile_id: 'prof_stu_1',
      current_internal: 28,
      current_external: 39,
      proposed_internal: 28,
      proposed_external: 45,
      reason: 'Requesting revaluation of Section B question 4b (virtual memory paging derivation).',
      status: 'pending',
      admin_notes: '',
      reviewed_by_id: null,
      created_at: '2025-12-19T16:10:00.000Z',
      reviewed_at: null,
    },
  ];

  const audit_logs: AuditLog[] = [
    {
      id: 'aud_1',
      actor_profile_id: 'prof_adm_1',
      actor_name: 'Dr. Kavitha Nair',
      actor_role: 'admin',
      action: 'EXAM_PUBLISHED',
      entity_type: 'examination',
      entity_id: 'exam_s4_2025',
      details: 'Officially published Semester IV End-Semester Examination results for 6 students.',
      before_snapshot: { status: 'approved' },
      after_snapshot: { status: 'published' },
      created_at: '2025-12-14T09:45:00.000Z',
    },
    {
      id: 'aud_2',
      actor_profile_id: 'prof_fac_1',
      actor_name: 'Dr. Rajesh Kumar',
      actor_role: 'faculty',
      action: 'MARKS_SUBMITTED',
      entity_type: 'marks',
      entity_id: 'sub_cs501',
      details: 'Submitted marks for CS501 (Software Engineering) for admin review.',
      before_snapshot: { status: 'draft', count: 4 },
      after_snapshot: { status: 'submitted', count: 4 },
      created_at: '2026-04-29T11:20:00.000Z',
    },
  ];

  return {
    profiles,
    students,
    faculty,
    departments,
    subjects,
    semesters,
    academic_years,
    examinations,
    faculty_subject_assignments,
    student_enrollments,
    marks,
    grades,
    results,
    notifications,
    result_correction_requests,
    audit_logs,
    institution_settings: settings,
    password_reset_tokens: [],
    ai_command_history: [],
    ai_execution_logs: [],
    ai_operation_approvals: [],
    ai_change_snapshots: [],
  };
}

let cachedDb: CampusDatabase | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDb(): CampusDatabase {
  if (cachedDb) return cachedDb;
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as CampusDatabase;
      parsed.ai_command_history = Array.isArray(parsed.ai_command_history) ? parsed.ai_command_history : [];
      parsed.ai_execution_logs = Array.isArray(parsed.ai_execution_logs) ? parsed.ai_execution_logs : [];
      parsed.ai_operation_approvals = Array.isArray(parsed.ai_operation_approvals) ? parsed.ai_operation_approvals : [];
      parsed.ai_change_snapshots = Array.isArray(parsed.ai_change_snapshots) ? parsed.ai_change_snapshots : [];
      let migrated = false;
      if (!parsed.profiles.some((p) => p.email.toLowerCase() === 'kodetiraghavendra@gmail.com')) {
        parsed.profiles.push(
          makeProfile(
            'prof_adm_2',
            'kodetiraghavendra@gmail.com',
            'ADM-002',
            'Kodeti Raghavendra',
            'admin',
            process.env.ADMIN_PASSCODE?.trim() || undefined,
            '/src/assets/images/admin_avatar_profile_1798007461474.jpg',
            ''
          )
        );
        migrated = true;
      }
      cachedDb = parsed;
      if (migrated) {
        saveDb(cachedDb);
      }
      return cachedDb;
    } catch {
      // Rebuild clean seed store if file is unreadable
    }
  }
  cachedDb = buildSeedDatabase();
  saveDb(cachedDb);
  return cachedDb;
}

export function saveDb(db: CampusDatabase): void {
  ensureDir();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  cachedDb = db;
}

export function addAuditLog(
  db: CampusDatabase,
  actor: { id: string; full_name: string; role: UserRole },
  action: string,
  entity_type: string,
  entity_id: string,
  details: string,
  before_snapshot: Record<string, unknown> | null = null,
  after_snapshot: Record<string, unknown> | null = null
): void {
  db.audit_logs.unshift({
    id: createId('aud'),
    actor_profile_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action,
    entity_type,
    entity_id,
    details,
    before_snapshot,
    after_snapshot,
    created_at: new Date().toISOString(),
  });
}

export function recomputePublishedResultsForExam(
  db: CampusDatabase,
  examId: string,
  publisherProfileId: string
): number {
  const exam = db.examinations.find((e) => e.id === examId);
  if (!exam) return 0;
  const sem = db.semesters.find((s) => s.id === exam.semester_id);
  if (!sem) return 0;

  // Remove old non-revoked results for this exam and rebuild from published marks
  db.results = db.results.filter((r) => r.examination_id !== examId);

  const studentIds = Array.from(
    new Set(
      db.marks
        .filter((m) => m.examination_id === examId && m.status === 'published')
        .map((m) => m.student_id)
    )
  );

  const publishedAt = exam.published_at || new Date().toISOString();
  exam.published_at = publishedAt;
  exam.published_by_id = publisherProfileId;

  for (const studentId of studentIds) {
    const student = db.students.find((s) => s.id === studentId);
    if (!student) continue;

    const stuMarks = db.marks.filter(
      (m) => m.student_id === studentId && m.examination_id === examId && m.status === 'published'
    );
    const items = stuMarks
      .map((mark) => {
        const subject = db.subjects.find((sub) => sub.id === mark.subject_id);
        return subject ? { subject, mark } : null;
      })
      .filter((x): x is { subject: Subject; mark: MarkRecord } => x !== null);

    if (items.length === 0) continue;

    const calc = calculateSemesterSgpa(items, db.grades, db.institution_settings);

    // Recompute cumulative CGPA across all published semesters for this student
    const existingOther = db.results
      .filter((r) => r.student_id === studentId && !r.is_revoked && r.examination_id !== examId)
      .map((r) => ({
        semNum: db.semesters.find((s) => s.id === r.semester_id)?.number ?? 0,
        totalCredits: r.total_credits,
        sgpa: r.sgpa,
      }));

    existingOther.push({ semNum: sem.number, totalCredits: calc.totalCredits, sgpa: calc.sgpa });
    existingOther.sort((a, b) => a.semNum - b.semNum);

    const cumulativeCgpa = calculateCumulativeCgpa(
      existingOther.filter((e) => e.semNum <= sem.number),
      db.institution_settings.sgpa_rounding_decimals
    );

    db.results.push({
      id: `res_${studentId}_${examId}`,
      student_id: studentId,
      examination_id: examId,
      semester_id: exam.semester_id,
      academic_year_id: exam.academic_year_id,
      total_credits: calc.totalCredits,
      earned_credits: calc.earnedCredits,
      sgpa: calc.sgpa,
      cumulative_cgpa: cumulativeCgpa,
      backlog_count: calc.backlogCount,
      pass_status: calc.passStatus,
      verification_code: generateVerificationCode(exam.memo_prefix, sem.number, student.roll_number, `${examId}_${publishedAt}`),
      published_at: publishedAt,
      published_by_id: publisherProfileId,
      is_revoked: false,
    });
  }

  // Re-sync cumulative_cgpa across ALL semesters for affected students
  for (const studentId of studentIds) {
    const stuResults = db.results
      .filter((r) => r.student_id === studentId && !r.is_revoked)
      .sort((a, b) => {
        const semA = db.semesters.find((s) => s.id === a.semester_id)?.number ?? 0;
        const semB = db.semesters.find((s) => s.id === b.semester_id)?.number ?? 0;
        return semA - semB;
      });
    const running: Array<{ totalCredits: number; sgpa: number }> = [];
    for (const r of stuResults) {
      running.push({ totalCredits: r.total_credits, sgpa: r.sgpa });
      r.cumulative_cgpa = calculateCumulativeCgpa(running, db.institution_settings.sgpa_rounding_decimals);
    }
  }

  return studentIds.length;
}
