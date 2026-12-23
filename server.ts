import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  generateTemporaryPassword,
  hashPassword,
  hashResetToken,
  issueToken,
  requireAuth,
  requireRole,
  verifyPassword,
  verifySecretString,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  addAuditLog,
  createId,
  getDb,
  recomputePublishedResultsForExam,
  saveDb,
} from './server/db.ts';
import {
  buildAdminAnalytics,
  buildSessionUser,
  getStudentPublishedResults,
} from './server/queries.ts';
import { evaluateSubjectMark, roundTo } from './server/calculations.ts';
import {
  applyApproval,
  cancelApproval,
  getOrCreateConversation,
  revertSnapshot,
  runAutonomousAgentCommand,
  stageFileImportPlan,
} from './server/agent.ts';
import type { MarkRecord, UserRole } from './src/types/campus.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '5mb' }));

// Helper to resolve current actor profile
function getActor(req: AuthenticatedRequest) {
  const db = getDb();
  const prof = db.profiles.find((p) => p.id === req.auth?.sub && p.active);
  return { db, prof };
}

// =========================================================================
// PUBLIC CONFIG & HEALTH
// =========================================================================
app.get('/api/config/public', (_req, res) => {
  const db = getDb();
  res.json({
    institution: db.institution_settings,
    departments: db.departments.filter((d) => d.active),
  });
});

// =========================================================================
// AUTHENTICATION & PROFILE MANAGEMENT
// =========================================================================
const loginSchema = z.object({
  identifier: z.string().trim().min(2).max(120),
  password: z.string().min(1).max(200),
});

app.get('/api/auth/setup-status', (_req, res) => {
  const db = getDb();
  const adminEnvConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const unclaimed_accounts = db.profiles
    .filter((p) => {
      if (!p.active) return false;
      if (p.role === 'admin' && adminEnvConfigured) return false;
      return p.password_claimed === false || !p.password_hash;
    })
    .map((p) => ({
      identifier: p.identifier,
      full_name: p.full_name,
      role: p.role,
    }));

  res.json({
    admin_env_configured: adminEnvConfigured,
    unclaimed_accounts,
  });
});

app.post('/api/auth/claim-account', (req, res) => {
  const schema = z.object({
    identifier: z.string().trim().min(2).max(120),
    new_password: z.string().min(8).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose a valid account ID and a password of at least 8 characters.' });
    return;
  }
  const db = getDb();
  const needle = parsed.data.identifier.toLowerCase();
  const profile = db.profiles.find(
    (p) =>
      p.active &&
      (p.email.toLowerCase() === needle || p.identifier.toLowerCase() === needle)
  );
  if (!profile) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (profile.role === 'admin' && process.env.ADMIN_PASSCODE?.trim()) {
    res.status(403).json({ error: 'Admin password is managed by server environment configuration.' });
    return;
  }
  if (profile.password_claimed && profile.password_hash) {
    res.status(409).json({ error: 'This account has already been claimed. Sign in with your password.' });
    return;
  }

  const { hash, salt } = hashPassword(parsed.data.new_password);
  profile.password_hash = hash;
  profile.password_salt = salt;
  profile.password_claimed = true;
  profile.updated_at = new Date().toISOString();

  addAuditLog(db, profile, 'ACCOUNT_CLAIMED', 'profile', profile.id, `Initial password configured for ${profile.identifier}.`);
  saveDb(db);

  const token = issueToken({ id: profile.id, role: profile.role, email: profile.email });
  const session = buildSessionUser(db, profile.id);
  res.json({ token, user: session });
});

app.post('/api/auth/register', (req, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email(),
    roll_number: z.string().trim().min(3).max(30),
    department_id: z.string().min(1),
    password: z.string().min(8).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all fields (password must be at least 8 characters).' });
    return;
  }
  const db = getDb();
  const dept = db.departments.find((d) => d.id === parsed.data.department_id && d.active);
  if (!dept) {
    res.status(400).json({ error: 'Select a valid department.' });
    return;
  }
  const dup = db.profiles.find(
    (p) =>
      p.email.toLowerCase() === parsed.data.email.toLowerCase() ||
      p.identifier.toLowerCase() === parsed.data.roll_number.toLowerCase()
  );
  if (dup) {
    res.status(409).json({ error: 'An account with that email or student ID already exists.' });
    return;
  }

  const profileId = createId('prof');
  const studentId = createId('stu');
  const currentSem = db.semesters.find((s) => s.is_current) || db.semesters[0];
  const { hash, salt } = hashPassword(parsed.data.password);
  const now = new Date().toISOString();

  // Strictly assign least-privilege student role on self-registration
  const newProfile = {
    id: profileId,
    email: parsed.data.email.toLowerCase(),
    identifier: parsed.data.roll_number.toUpperCase(),
    full_name: parsed.data.full_name,
    role: 'student' as const,
    password_hash: hash,
    password_salt: salt,
    password_claimed: true,
    avatar_url: '',
    phone: '',
    active: true,
    created_at: now,
    updated_at: now,
  };
  db.profiles.push(newProfile);
  db.students.push({
    id: studentId,
    profile_id: profileId,
    roll_number: parsed.data.roll_number.toUpperCase(),
    hall_ticket_number: parsed.data.roll_number.toUpperCase(),
    department_id: dept.id,
    branch: `B.E. ${dept.name}`,
    year: 1,
    current_semester_id: currentSem.id,
    admission_year: new Date().getFullYear(),
    section: 'A',
    status: 'active',
  });

  addAuditLog(db, newProfile, 'STUDENT_SELF_REGISTERED', 'student', studentId, `Registered student account ${newProfile.identifier}.`);
  saveDb(db);

  const token = issueToken({ id: newProfile.id, role: newProfile.role, email: newProfile.email });
  res.status(201).json({ token, user: buildSessionUser(db, newProfile.id) });
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid Student ID/Email and password.' });
    return;
  }
  const db = getDb();
  const needle = parsed.data.identifier.toLowerCase();
  const profile = db.profiles.find(
    (p) =>
      p.active &&
      (p.email.toLowerCase() === needle || p.identifier.toLowerCase() === needle)
  );

  if (!profile) {
    res.status(401).json({ error: 'Invalid credentials. Check your ID/email and password.' });
    return;
  }

  const adminPasscode = process.env.ADMIN_PASSCODE?.trim();
  const isEnvAdminMatch =
    profile.role === 'admin' &&
    Boolean(adminPasscode) &&
    verifySecretString(parsed.data.password, adminPasscode!);

  const isHashMatch = verifyPassword(parsed.data.password, profile.password_hash, profile.password_salt);

  if (!isEnvAdminMatch && !isHashMatch) {
    if (profile.password_claimed === false || !profile.password_hash) {
      res.status(403).json({
        error: 'This account has not set an initial password yet. Use "Set Initial Password" below to claim it.',
      });
      return;
    }
    res.status(401).json({ error: 'Invalid credentials. Check your ID/email and password.' });
    return;
  }

  const token = issueToken({ id: profile.id, role: profile.role, email: profile.email });
  const session = buildSessionUser(db, profile.id);
  res.json({ token, user: session });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const session = buildSessionUser(db, req.auth!.sub);
  if (!session) {
    res.status(401).json({ error: 'Account not found or inactive.' });
    return;
  }
  res.json({ user: session });
});

app.post('/api/auth/forgot-password', (req, res) => {
  const schema = z.object({ identifier: z.string().trim().min(2).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your registered email or Student/Employee ID.' });
    return;
  }
  const db = getDb();
  const needle = parsed.data.identifier.toLowerCase();
  const profile = db.profiles.find(
    (p) =>
      p.active &&
      (p.email.toLowerCase() === needle || p.identifier.toLowerCase() === needle)
  );
  if (profile) {
    db.notifications.unshift({
      id: createId('notif'),
      user_profile_id: null,
      target_role: 'admin',
      title: `Password Reset Request: ${profile.identifier}`,
      message: `${profile.full_name} requested a password reset. Issue a single-use reset code from Administration.`,
      category: 'announcement',
      related_exam_id: null,
      read_by: [],
      created_at: new Date().toISOString(),
    });
    addAuditLog(db, profile, 'PASSWORD_RESET_REQUESTED', 'profile', profile.id, `Password reset requested for ${profile.identifier}.`);
    saveDb(db);
  }
  // Never leak account existence or raw reset codes in public HTTP responses
  res.json({
    message:
      'If an account matches that ID or email, a reset request has been forwarded to the Examination Office administrator to issue a one-time code.',
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const schema = z.object({
    identifier: z.string().trim().min(2).max(120),
    reset_code: z.string().trim().min(6).max(32),
    new_password: z.string().min(8).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all fields (password min 8 characters).' });
    return;
  }
  const db = getDb();
  const needle = parsed.data.identifier.toLowerCase();
  const profile = db.profiles.find(
    (p) =>
      p.active &&
      (p.email.toLowerCase() === needle || p.identifier.toLowerCase() === needle)
  );
  if (!profile) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }
  const submittedHash = hashResetToken(parsed.data.reset_code);
  const record = db.password_reset_tokens.find(
    (t) =>
      t.profile_id === profile.id &&
      t.token_hash === submittedHash &&
      !t.used &&
      new Date(t.expires_at).getTime() > Date.now()
  );
  if (!record) {
    res.status(400).json({ error: 'Reset code is invalid or has expired.' });
    return;
  }
  const { hash, salt } = hashPassword(parsed.data.new_password);
  profile.password_hash = hash;
  profile.password_salt = salt;
  profile.password_claimed = true;
  profile.updated_at = new Date().toISOString();
  record.used = true;
  addAuditLog(db, profile, 'PASSWORD_RESET', 'profile', profile.id, `Password reset completed for ${profile.identifier}.`);
  saveDb(db);
  res.json({ message: 'Your password has been reset. You can now sign in.' });
});

app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(2).max(100),
    phone: z.string().trim().max(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid name and phone number.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  // Students cannot arbitrarily alter their registered official name
  if (prof.role !== 'student') {
    prof.full_name = parsed.data.full_name;
  }
  prof.phone = parsed.data.phone;
  prof.updated_at = new Date().toISOString();
  saveDb(db);
  res.json({ user: buildSessionUser(db, prof.id) });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    current_password: z.string().min(1),
    new_password: z.string().min(6).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  if (!verifyPassword(parsed.data.current_password, prof.password_hash, prof.password_salt)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  const { hash, salt } = hashPassword(parsed.data.new_password);
  prof.password_hash = hash;
  prof.password_salt = salt;
  prof.updated_at = new Date().toISOString();
  addAuditLog(db, prof, 'PASSWORD_CHANGED', 'profile', prof.id, `Password updated by ${prof.identifier}.`);
  saveDb(db);
  res.json({ message: 'Password updated successfully.' });
});

// =========================================================================
// NOTIFICATIONS (ALL ROLES)
// =========================================================================
app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const items = db.notifications
    .filter(
      (n) =>
        n.user_profile_id === prof.id ||
        (n.user_profile_id === null && (n.target_role === 'all' || n.target_role === prof.role))
    )
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((n) => ({
      ...n,
      is_read: n.read_by.includes(prof.id),
    }));

  const unread_count = items.filter((i) => !i.is_read).length;
  res.json({ notifications: items, unread_count });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const notif = db.notifications.find((n) => n.id === req.params.id);
  if (notif && !notif.read_by.includes(prof.id)) {
    notif.read_by.push(prof.id);
    saveDb(db);
  }
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  for (const n of db.notifications) {
    const visible =
      n.user_profile_id === prof.id ||
      (n.user_profile_id === null && (n.target_role === 'all' || n.target_role === prof.role));
    if (visible && !n.read_by.includes(prof.id)) {
      n.read_by.push(prof.id);
    }
  }
  saveDb(db);
  res.json({ ok: true });
});

// =========================================================================
// STUDENT ROUTES (STRICTLY OWN PUBLISHED RECORDS ONLY)
// =========================================================================
app.get('/api/student/dashboard', requireAuth, requireRole('student'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const student = db.students.find((s) => s.profile_id === prof.id);
  if (!student) {
    res.status(404).json({ error: 'Student academic profile not found.' });
    return;
  }

  const publishedResults = getStudentPublishedResults(db, student.id);
  const latest = publishedResults.length > 0 ? publishedResults[publishedResults.length - 1] : null;
  const totalCreditsEarned = publishedResults.reduce((acc, r) => acc + r.earned_credits, 0);
  const totalCreditsAttempted = publishedResults.reduce((acc, r) => acc + r.total_credits, 0);
  const totalBacklogs = publishedResults.reduce((acc, r) => acc + r.backlog_count, 0);
  const totalSubjects = publishedResults.reduce((acc, r) => acc + r.subjects.length, 0);
  const passedSubjects = publishedResults.reduce(
    (acc, r) => acc + r.subjects.filter((s) => s.result_status === 'PASS').length,
    0
  );
  const passPercentage = totalSubjects > 0 ? roundTo((passedSubjects / totalSubjects) * 100, 1) : 0;

  const correctionRequests = db.result_correction_requests
    .filter((c) => c.student_id === student.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((c) => {
      const sub = db.subjects.find((s) => s.id === c.subject_id);
      const exam = db.examinations.find((e) => e.id === c.examination_id);
      return {
        ...c,
        subject_code: sub?.code ?? '',
        subject_name: sub?.name ?? '',
        examination_name: exam?.name ?? '',
      };
    });

  res.json({
    summary: {
      latest_sgpa: latest?.sgpa ?? 0,
      overall_cgpa: latest?.cumulative_cgpa ?? 0,
      total_credits_earned: totalCreditsEarned,
      total_credits_attempted: totalCreditsAttempted,
      backlog_subjects: totalBacklogs,
      pass_percentage: passPercentage,
      published_semesters_count: publishedResults.length,
    },
    latest_result: latest,
    published_results: publishedResults,
    grading_scale: [...db.grades].sort((a, b) => a.sort_order - b.sort_order),
    institution: db.institution_settings,
    academic_years: db.academic_years,
    correction_requests: correctionRequests,
  });
});

app.get('/api/student/results', requireAuth, requireRole('student'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const student = db.students.find((s) => s.profile_id === prof.id);
  if (!student) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }
  res.json({
    results: getStudentPublishedResults(db, student.id),
    grading_scale: [...db.grades].sort((a, b) => a.sort_order - b.sort_order),
    academic_years: db.academic_years,
    institution: db.institution_settings,
  });
});

app.post('/api/student/corrections', requireAuth, requireRole('student'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    subject_id: z.string().min(1),
    examination_id: z.string().min(1),
    reason: z.string().trim().min(10).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please explain your revaluation/correction reason (at least 10 characters).' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const student = db.students.find((s) => s.profile_id === prof.id);
  if (!student) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }
  const mark = db.marks.find(
    (m) =>
      m.student_id === student.id &&
      m.subject_id === parsed.data.subject_id &&
      m.examination_id === parsed.data.examination_id &&
      m.status === 'published'
  );
  if (!mark) {
    res.status(400).json({ error: 'Corrections can only be requested for your officially published subjects.' });
    return;
  }
  const existingPending = db.result_correction_requests.find(
    (c) =>
      c.student_id === student.id &&
      c.subject_id === parsed.data.subject_id &&
      c.examination_id === parsed.data.examination_id &&
      c.status === 'pending'
  );
  if (existingPending) {
    res.status(409).json({ error: 'A pending revaluation request already exists for this subject.' });
    return;
  }
  const request = {
    id: createId('corr'),
    student_id: student.id,
    subject_id: parsed.data.subject_id,
    examination_id: parsed.data.examination_id,
    requested_by_profile_id: prof.id,
    current_internal: mark.internal_marks,
    current_external: mark.external_marks,
    proposed_internal: mark.internal_marks,
    proposed_external: null,
    reason: parsed.data.reason,
    status: 'pending' as const,
    admin_notes: '',
    reviewed_by_id: null,
    created_at: new Date().toISOString(),
    reviewed_at: null,
  };
  db.result_correction_requests.unshift(request);
  const sub = db.subjects.find((s) => s.id === parsed.data.subject_id);
  db.notifications.unshift({
    id: createId('notif'),
    user_profile_id: null,
    target_role: 'admin',
    title: `New Revaluation Request: ${sub?.code ?? 'Subject'}`,
    message: `${prof.full_name} (${student.roll_number}) submitted a revaluation request for ${sub?.name ?? 'a subject'}.`,
    category: 'revaluation',
    related_exam_id: parsed.data.examination_id,
    read_by: [],
    created_at: new Date().toISOString(),
  });
  addAuditLog(
    db,
    prof,
    'CORRECTION_REQUESTED',
    'result_correction_requests',
    request.id,
    `Requested revaluation for ${sub?.code ?? parsed.data.subject_id}.`
  );
  saveDb(db);
  res.status(201).json({ request });
});

// =========================================================================
// FACULTY ROUTES (ASSIGNED SUBJECTS & AUTHORIZED MARKS ENTRY)
// =========================================================================
app.get('/api/faculty/dashboard', requireAuth, requireRole('faculty'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.profile_id === prof.id);
  if (!fac) {
    res.status(404).json({ error: 'Faculty profile not found.' });
    return;
  }

  const assignments = db.faculty_subject_assignments
    .filter((a) => a.faculty_id === fac.id)
    .map((a) => {
      const subject = db.subjects.find((s) => s.id === a.subject_id)!;
      const sem = db.semesters.find((s) => s.id === a.semester_id)!;
      const ay = db.academic_years.find((y) => y.id === a.academic_year_id)!;
      const dept = db.departments.find((d) => d.id === subject.department_id);
      const exam = db.examinations.find(
        (e) => e.semester_id === a.semester_id && e.academic_year_id === a.academic_year_id
      );
      const enrollments = exam
        ? db.student_enrollments.filter((en) => en.subject_id === a.subject_id && en.examination_id === exam.id)
        : [];
      const marks = exam
        ? db.marks.filter((m) => m.subject_id === a.subject_id && m.examination_id === exam.id)
        : [];

      const draftCount = marks.filter((m) => m.status === 'draft').length;
      const submittedCount = marks.filter((m) => m.status === 'submitted').length;
      const approvedCount = marks.filter((m) => m.status === 'approved').length;
      const publishedCount = marks.filter((m) => m.status === 'published').length;
      const rejectedCount = marks.filter((m) => m.status === 'rejected').length;
      const missingCount = marks.filter(
        (m) =>
          m.internal_marks === null ||
          (a.can_enter_external && m.external_marks === null)
      ).length;

      let submission_status: 'draft' | 'submitted' | 'approved' | 'published' | 'rejected' | 'not_started' =
        'not_started';
      if (marks.length === 0) submission_status = 'not_started';
      else if (publishedCount === marks.length) submission_status = 'published';
      else if (approvedCount === marks.length) submission_status = 'approved';
      else if (rejectedCount > 0) submission_status = 'rejected';
      else if (submittedCount === marks.length) submission_status = 'submitted';
      else submission_status = 'draft';

      return {
        ...a,
        subject,
        department_name: dept?.name ?? '',
        department_code: dept?.code ?? '',
        semester_label: sem?.label ?? '',
        academic_year_label: ay?.label ?? '',
        examination: exam ?? null,
        total_students: enrollments.length,
        draft_count: draftCount,
        submitted_count: submittedCount,
        approved_count: approvedCount,
        published_count: publishedCount,
        rejected_count: rejectedCount,
        missing_count: missingCount,
        submission_status,
      };
    });

  res.json({
    faculty: {
      ...fac,
      full_name: prof.full_name,
      email: prof.email,
      avatar_url: prof.avatar_url,
    },
    assignments,
    grading_scale: [...db.grades].sort((a, b) => a.sort_order - b.sort_order),
    institution: db.institution_settings,
  });
});

app.get('/api/faculty/assignments/:assignmentId/roster', requireAuth, requireRole('faculty'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.profile_id === prof.id);
  const assignment = db.faculty_subject_assignments.find(
    (a) => a.id === req.params.assignmentId && a.faculty_id === fac?.id
  );
  if (!assignment) {
    res.status(403).json({ error: 'You are not assigned to this subject.' });
    return;
  }
  const subject = db.subjects.find((s) => s.id === assignment.subject_id)!;
  const exam = db.examinations.find(
    (e) => e.semester_id === assignment.semester_id && e.academic_year_id === assignment.academic_year_id
  );
  if (!exam) {
    res.status(404).json({ error: 'No active examination found for this subject semester.' });
    return;
  }

  const enrollments = db.student_enrollments.filter(
    (en) => en.subject_id === subject.id && en.examination_id === exam.id
  );

  const roster = enrollments
    .map((en) => {
      const stu = db.students.find((s) => s.id === en.student_id);
      if (!stu) return null;
      const stuProf = db.profiles.find((p) => p.id === stu.profile_id);
      let mark = db.marks.find(
        (m) => m.student_id === stu.id && m.subject_id === subject.id && m.examination_id === exam.id
      );
      if (!mark) {
        mark = {
          id: `pending_${stu.id}_${subject.id}_${exam.id}`,
          student_id: stu.id,
          subject_id: subject.id,
          examination_id: exam.id,
          internal_marks: null,
          external_marks: null,
          total_marks: null,
          status: 'draft',
          entered_by_faculty_id: fac!.id,
          submitted_at: null,
          approved_by_id: null,
          approved_at: null,
          remarks: '',
          updated_at: new Date().toISOString(),
        };
      }
      return {
        student_id: stu.id,
        roll_number: stu.roll_number,
        hall_ticket_number: stu.hall_ticket_number,
        full_name: stuProf?.full_name ?? 'Unknown',
        section: stu.section,
        mark,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.roll_number.localeCompare(b.roll_number));

  res.json({ assignment, subject, examination: exam, roster });
});

const marksSaveSchema = z.object({
  assignment_id: z.string().min(1),
  entries: z
    .array(
      z.object({
        student_id: z.string().min(1),
        internal_marks: z.number().min(0).nullable().optional(),
        external_marks: z.number().min(0).nullable().optional(),
        remarks: z.string().max(240).optional(),
      })
    )
    .min(1),
});

app.put('/api/faculty/marks', requireAuth, requireRole('faculty'), (req: AuthenticatedRequest, res) => {
  const parsed = marksSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid marks payload. Check numeric values.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.profile_id === prof.id);
  const assignment = db.faculty_subject_assignments.find(
    (a) => a.id === parsed.data.assignment_id && a.faculty_id === fac?.id
  );
  if (!assignment) {
    res.status(403).json({ error: 'You are not authorized to edit marks for this subject.' });
    return;
  }
  const subject = db.subjects.find((s) => s.id === assignment.subject_id)!;
  const exam = db.examinations.find(
    (e) => e.semester_id === assignment.semester_id && e.academic_year_id === assignment.academic_year_id
  );
  if (!exam) {
    res.status(404).json({ error: 'No examination found for this assignment.' });
    return;
  }
  if (exam.status === 'published') {
    res.status(400).json({ error: 'Published examination results are locked. Use the admin correction workflow.' });
    return;
  }

  const validationErrors: string[] = [];
  let updatedCount = 0;

  for (const entry of parsed.data.entries) {
    const stu = db.students.find((s) => s.id === entry.student_id);
    if (!stu) {
      validationErrors.push(`Student ID ${entry.student_id} not found.`);
      continue;
    }
    const existing = db.marks.find(
      (m) => m.student_id === stu.id && m.subject_id === subject.id && m.examination_id === exam.id
    );
    if (existing && (existing.status === 'approved' || existing.status === 'published')) {
      validationErrors.push(`${stu.roll_number}: Marks are locked (${existing.status}).`);
      continue;
    }

    const nextInternal =
      entry.internal_marks !== undefined ? entry.internal_marks : existing?.internal_marks ?? null;
    let nextExternal = existing?.external_marks ?? null;

    if (entry.external_marks !== undefined) {
      if (!assignment.can_enter_external || !db.institution_settings.allow_external_marks_by_faculty) {
        if (entry.external_marks !== existing?.external_marks) {
          validationErrors.push(`${stu.roll_number}: You are not authorized to enter external marks for ${subject.code}.`);
          continue;
        }
      } else {
        nextExternal = entry.external_marks;
      }
    }

    if (nextInternal !== null && (nextInternal < 0 || nextInternal > subject.internal_max)) {
      validationErrors.push(`${stu.roll_number}: Internal marks must be between 0 and ${subject.internal_max}.`);
      continue;
    }
    if (nextExternal !== null && (nextExternal < 0 || nextExternal > subject.external_max)) {
      validationErrors.push(`${stu.roll_number}: External marks must be between 0 and ${subject.external_max}.`);
      continue;
    }

    const before = existing
      ? { internal: existing.internal_marks, external: existing.external_marks, status: existing.status }
      : null;

    const total =
      nextInternal !== null && nextExternal !== null ? roundTo(nextInternal + nextExternal, 2) : null;

    if (existing) {
      existing.internal_marks = nextInternal;
      existing.external_marks = nextExternal;
      existing.total_marks = total;
      existing.remarks = entry.remarks !== undefined ? entry.remarks : existing.remarks;
      existing.status = existing.status === 'rejected' ? 'draft' : existing.status;
      existing.entered_by_faculty_id = fac!.id;
      existing.updated_at = new Date().toISOString();
    } else {
      db.marks.push({
        id: createId('mrk'),
        student_id: stu.id,
        subject_id: subject.id,
        examination_id: exam.id,
        internal_marks: nextInternal,
        external_marks: nextExternal,
        total_marks: total,
        status: 'draft',
        entered_by_faculty_id: fac!.id,
        submitted_at: null,
        approved_by_id: null,
        approved_at: null,
        remarks: entry.remarks ?? '',
        updated_at: new Date().toISOString(),
      });
    }

    if (!before || before.internal !== nextInternal || before.external !== nextExternal) {
      addAuditLog(
        db,
        prof,
        'MARKS_UPDATED',
        'marks',
        `${stu.roll_number}:${subject.code}`,
        `Updated marks for ${stu.roll_number} in ${subject.code} (${exam.name}).`,
        before,
        { internal: nextInternal, external: nextExternal, total }
      );
      updatedCount += 1;
    }
  }

  saveDb(db);
  res.json({
    updated_count: updatedCount,
    warnings: validationErrors,
    message:
      validationErrors.length > 0
        ? `Saved ${updatedCount} records with ${validationErrors.length} validation warning(s).`
        : `Saved ${updatedCount} mark record(s) successfully.`,
  });
});

app.post('/api/faculty/marks/bulk', requireAuth, requireRole('faculty'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    assignment_id: z.string().min(1),
    rows: z
      .array(
        z.object({
          roll_number: z.string().trim().min(1),
          internal_marks: z.union([z.number(), z.string(), z.null()]).optional(),
          external_marks: z.union([z.number(), z.string(), z.null()]).optional(),
          remarks: z.string().max(240).optional(),
        })
      )
      .min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Uploaded file contains invalid rows.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.profile_id === prof.id);
  const assignment = db.faculty_subject_assignments.find(
    (a) => a.id === parsed.data.assignment_id && a.faculty_id === fac?.id
  );
  if (!assignment) {
    res.status(403).json({ error: 'You are not assigned to this subject.' });
    return;
  }
  const subject = db.subjects.find((s) => s.id === assignment.subject_id)!;
  const exam = db.examinations.find(
    (e) => e.semester_id === assignment.semester_id && e.academic_year_id === assignment.academic_year_id
  );
  if (!exam || exam.status === 'published') {
    res.status(400).json({ error: 'Examination is not open for bulk marks upload.' });
    return;
  }

  const errors: string[] = [];
  let processed = 0;

  for (const row of parsed.data.rows) {
    const stu = db.students.find((s) => s.roll_number.toLowerCase() === row.roll_number.toLowerCase());
    if (!stu) {
      errors.push(`Roll No. "${row.roll_number}" not found.`);
      continue;
    }
    const enrolled = db.student_enrollments.some(
      (en) => en.student_id === stu.id && en.subject_id === subject.id && en.examination_id === exam.id
    );
    if (!enrolled) {
      errors.push(`${stu.roll_number}: Not enrolled in ${subject.code}.`);
      continue;
    }
    const parseNum = (v: unknown): number | null | 'invalid' => {
      if (v === undefined || v === null || String(v).trim() === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : 'invalid';
    };
    const intVal = parseNum(row.internal_marks);
    const extVal = parseNum(row.external_marks);
    if (intVal === 'invalid' || extVal === 'invalid') {
      errors.push(`${stu.roll_number}: Non-numeric marks detected.`);
      continue;
    }
    if (intVal !== null && (intVal < 0 || intVal > subject.internal_max)) {
      errors.push(`${stu.roll_number}: Internal ${intVal} exceeds range 0–${subject.internal_max}.`);
      continue;
    }
    if (extVal !== null && (extVal < 0 || extVal > subject.external_max)) {
      errors.push(`${stu.roll_number}: External ${extVal} exceeds range 0–${subject.external_max}.`);
      continue;
    }

    const existing = db.marks.find(
      (m) => m.student_id === stu.id && m.subject_id === subject.id && m.examination_id === exam.id
    );
    if (existing && (existing.status === 'approved' || existing.status === 'published')) {
      errors.push(`${stu.roll_number}: Marks already locked (${existing.status}).`);
      continue;
    }
    const nextInt = intVal !== null ? intVal : existing?.internal_marks ?? null;
    const nextExt =
      assignment.can_enter_external && extVal !== null ? extVal : existing?.external_marks ?? null;
    const total = nextInt !== null && nextExt !== null ? roundTo(nextInt + nextExt, 2) : null;

    if (existing) {
      existing.internal_marks = nextInt;
      existing.external_marks = nextExt;
      existing.total_marks = total;
      existing.remarks = row.remarks ?? existing.remarks;
      existing.status = 'draft';
      existing.updated_at = new Date().toISOString();
    } else {
      db.marks.push({
        id: createId('mrk'),
        student_id: stu.id,
        subject_id: subject.id,
        examination_id: exam.id,
        internal_marks: nextInt,
        external_marks: nextExt,
        total_marks: total,
        status: 'draft',
        entered_by_faculty_id: fac!.id,
        submitted_at: null,
        approved_by_id: null,
        approved_at: null,
        remarks: row.remarks ?? '',
        updated_at: new Date().toISOString(),
      });
    }
    processed += 1;
  }

  addAuditLog(
    db,
    prof,
    'MARKS_BULK_UPLOAD',
    'marks',
    subject.code,
    `Bulk uploaded ${processed} rows for ${subject.code} (${errors.length} warnings).`
  );
  saveDb(db);
  res.json({ processed, errors });
});

app.post('/api/faculty/assignments/:assignmentId/submit', requireAuth, requireRole('faculty'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.profile_id === prof.id);
  const assignment = db.faculty_subject_assignments.find(
    (a) => a.id === req.params.assignmentId && a.faculty_id === fac?.id
  );
  if (!assignment) {
    res.status(403).json({ error: 'You are not assigned to this subject.' });
    return;
  }
  const subject = db.subjects.find((s) => s.id === assignment.subject_id)!;
  const exam = db.examinations.find(
    (e) => e.semester_id === assignment.semester_id && e.academic_year_id === assignment.academic_year_id
  );
  if (!exam || exam.status === 'published') {
    res.status(400).json({ error: 'Cannot submit marks for a closed/published examination.' });
    return;
  }

  const enrollments = db.student_enrollments.filter(
    (en) => en.subject_id === subject.id && en.examination_id === exam.id
  );
  const missing: string[] = [];
  for (const en of enrollments) {
    const stu = db.students.find((s) => s.id === en.student_id);
    const m = db.marks.find(
      (mk) => mk.student_id === en.student_id && mk.subject_id === subject.id && mk.examination_id === exam.id
    );
    if (!m || m.internal_marks === null) {
      missing.push(`${stu?.roll_number ?? en.student_id}: Missing internal marks`);
    } else if (assignment.can_enter_external && m.external_marks === null) {
      missing.push(`${stu?.roll_number ?? en.student_id}: Missing external marks`);
    }
  }
  if (missing.length > 0) {
    res.status(400).json({
      error: 'Complete all required marks before submitting for approval.',
      missing,
    });
    return;
  }

  const now = new Date().toISOString();
  let count = 0;
  for (const en of enrollments) {
    const m = db.marks.find(
      (mk) => mk.student_id === en.student_id && mk.subject_id === subject.id && mk.examination_id === exam.id
    );
    if (m && m.status !== 'approved' && m.status !== 'published') {
      m.status = 'submitted';
      m.submitted_at = now;
      m.updated_at = now;
      count += 1;
    }
  }

  db.notifications.unshift({
    id: createId('notif'),
    user_profile_id: null,
    target_role: 'admin',
    title: `Marks Submitted: ${subject.code}`,
    message: `${prof.full_name} submitted ${count} student mark record(s) for ${subject.name} (${exam.name}).`,
    category: 'announcement',
    related_exam_id: exam.id,
    read_by: [],
    created_at: now,
  });

  addAuditLog(
    db,
    prof,
    'MARKS_SUBMITTED',
    'marks',
    subject.code,
    `Submitted ${count} marks records for ${subject.code} to Admin for approval.`,
    { status: 'draft' },
    { status: 'submitted', count }
  );
  saveDb(db);
  res.json({ message: `Submitted ${count} student records for admin approval.` });
});

app.get('/api/faculty/audit', requireAuth, requireRole('faculty'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.profile_id === prof.id);
  const assignedCodes = new Set(
    db.faculty_subject_assignments
      .filter((a) => a.faculty_id === fac?.id)
      .map((a) => db.subjects.find((s) => s.id === a.subject_id)?.code)
      .filter(Boolean)
  );
  const logs = db.audit_logs.filter(
    (l) =>
      l.actor_profile_id === prof.id ||
      Array.from(assignedCodes).some((code) => l.entity_id.includes(code!))
  );
  res.json({ logs });
});

// =========================================================================
// ADMIN ROUTES (FULL ERP MANAGEMENT, APPROVAL, PUBLISH & ANALYTICS)
// =========================================================================
app.get('/api/admin/overview', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const { db } = getActor(req);
  const pendingSubmissions = db.marks.filter((m) => m.status === 'submitted').length;
  const publishedExams = db.examinations.filter((e) => e.status === 'published').length;
  const pendingCorrections = db.result_correction_requests.filter((c) => c.status === 'pending').length;

  const deptId = typeof req.query.department_id === 'string' && req.query.department_id ? req.query.department_id : undefined;
  const semId = typeof req.query.semester_id === 'string' && req.query.semester_id ? req.query.semester_id : undefined;

  res.json({
    stats: {
      total_students: db.students.filter((s) => s.status === 'active').length,
      total_faculty: db.faculty.filter((f) => f.status === 'active').length,
      total_departments: db.departments.filter((d) => d.active).length,
      total_examinations: db.examinations.length,
      published_results: publishedExams,
      pending_submissions: pendingSubmissions,
      pending_corrections: pendingCorrections,
    },
    analytics: buildAdminAnalytics(db, { department_id: deptId, semester_id: semId }),
    departments: db.departments,
    semesters: db.semesters,
    academic_years: db.academic_years,
    institution: db.institution_settings,
  });
});

// STUDENTS CRUD
app.get('/api/admin/students', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const students = db.students.map((st) => {
    const prof = db.profiles.find((p) => p.id === st.profile_id);
    const dept = db.departments.find((d) => d.id === st.department_id);
    const sem = db.semesters.find((s) => s.id === st.current_semester_id);
    const stuRes = db.results.filter((r) => r.student_id === st.id && !r.is_revoked);
    const latestRes = stuRes.length > 0 ? stuRes[stuRes.length - 1] : null;
    return {
      ...st,
      full_name: prof?.full_name ?? '',
      email: prof?.email ?? '',
      phone: prof?.phone ?? '',
      active: prof?.active ?? false,
      department_code: dept?.code ?? '',
      department_name: dept?.name ?? '',
      semester_label: sem?.label ?? '',
      cgpa: latestRes?.cumulative_cgpa ?? null,
    };
  });
  res.json({ students });
});

app.post('/api/admin/students', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email(),
    roll_number: z.string().trim().min(2).max(30),
    hall_ticket_number: z.string().trim().min(2).max(30),
    department_id: z.string().min(1),
    branch: z.string().trim().min(2).max(120),
    year: z.number().int().min(1).max(4),
    current_semester_id: z.string().min(1),
    section: z.string().trim().min(1).max(5),
    phone: z.string().trim().max(30).optional(),
    initial_password: z.string().min(6).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required student fields accurately.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const dup = db.profiles.find(
    (p) =>
      p.email.toLowerCase() === parsed.data.email.toLowerCase() ||
      p.identifier.toLowerCase() === parsed.data.roll_number.toLowerCase()
  );
  if (dup) {
    res.status(409).json({ error: 'A user with that email or roll number already exists.' });
    return;
  }

  const profileId = createId('prof');
  const studentId = createId('stu');
  const initialPassword = parsed.data.initial_password || generateTemporaryPassword();
  const { hash, salt } = hashPassword(initialPassword);
  const now = new Date().toISOString();

  db.profiles.push({
    id: profileId,
    email: parsed.data.email.toLowerCase(),
    identifier: parsed.data.roll_number.toUpperCase(),
    full_name: parsed.data.full_name,
    role: 'student',
    password_hash: hash,
    password_salt: salt,
    password_claimed: true,
    avatar_url: '',
    phone: parsed.data.phone ?? '',
    active: true,
    created_at: now,
    updated_at: now,
  });

  db.students.push({
    id: studentId,
    profile_id: profileId,
    roll_number: parsed.data.roll_number.toUpperCase(),
    hall_ticket_number: parsed.data.hall_ticket_number.toUpperCase(),
    department_id: parsed.data.department_id,
    branch: parsed.data.branch,
    year: parsed.data.year,
    current_semester_id: parsed.data.current_semester_id,
    admission_year: new Date().getFullYear() - (parsed.data.year - 1),
    section: parsed.data.section.toUpperCase(),
    status: 'active',
  });

  addAuditLog(db, prof, 'STUDENT_CREATED', 'student', studentId, `Added student ${parsed.data.roll_number.toUpperCase()} (${parsed.data.full_name}).`);
  saveDb(db);
  res.status(201).json({ id: studentId, temporary_password: parsed.data.initial_password ? undefined : initialPassword });
});

app.put('/api/admin/students/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email(),
    roll_number: z.string().trim().min(2).max(30).optional(),
    hall_ticket_number: z.string().trim().min(2).max(30).optional(),
    department_id: z.string().min(1),
    branch: z.string().trim().min(2).max(120),
    year: z.number().int().min(1).max(4),
    current_semester_id: z.string().min(1),
    admission_year: z.number().int().min(2000).max(2035).optional(),
    section: z.string().trim().min(1).max(5),
    phone: z.string().trim().max(30).optional(),
    status: z.enum(['active', 'inactive', 'graduated']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid student update details.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const st = db.students.find((s) => s.id === req.params.id);
  if (!st) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  if (!db.departments.some((d) => d.id === parsed.data.department_id)) {
    res.status(400).json({ error: 'Selected department does not exist.' });
    return;
  }
  if (!db.semesters.some((s) => s.id === parsed.data.current_semester_id)) {
    res.status(400).json({ error: 'Selected semester does not exist.' });
    return;
  }

  const nextEmail = parsed.data.email.toLowerCase();
  const nextRoll = (parsed.data.roll_number || st.roll_number).toUpperCase();
  const conflict = db.profiles.find(
    (p) =>
      p.id !== st.profile_id &&
      (p.email.toLowerCase() === nextEmail || p.identifier.toLowerCase() === nextRoll.toLowerCase())
  );
  if (conflict) {
    res.status(409).json({ error: 'Another user already uses that email or roll number.' });
    return;
  }

  const stProf = db.profiles.find((p) => p.id === st.profile_id);
  if (stProf) {
    stProf.full_name = parsed.data.full_name;
    stProf.email = nextEmail;
    stProf.identifier = nextRoll;
    stProf.phone = parsed.data.phone ?? stProf.phone;
    stProf.active = parsed.data.status === 'active';
    stProf.updated_at = new Date().toISOString();
  }
  st.roll_number = nextRoll;
  if (parsed.data.hall_ticket_number) {
    st.hall_ticket_number = parsed.data.hall_ticket_number.toUpperCase();
  }
  st.department_id = parsed.data.department_id;
  st.branch = parsed.data.branch;
  st.year = parsed.data.year;
  st.current_semester_id = parsed.data.current_semester_id;
  if (parsed.data.admission_year !== undefined) {
    st.admission_year = parsed.data.admission_year;
  }
  st.section = parsed.data.section.toUpperCase();
  st.status = parsed.data.status;

  addAuditLog(db, prof, 'STUDENT_UPDATED', 'student', st.id, `Updated details for student ${st.roll_number} (${parsed.data.full_name}).`);
  saveDb(db);
  res.json({ ok: true, student: st });
});

app.delete('/api/admin/students/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const st = db.students.find((s) => s.id === req.params.id);
  if (!st) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  st.status = 'inactive';
  const stProf = db.profiles.find((p) => p.id === st.profile_id);
  if (stProf) stProf.active = false;
  addAuditLog(db, prof, 'STUDENT_DEACTIVATED', 'student', st.id, `Deactivated student ${st.roll_number}.`);
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/admin/students/bulk', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    rows: z.array(
      z.object({
        roll_number: z.string().trim().min(2),
        hall_ticket_number: z.string().trim().min(2).optional(),
        full_name: z.string().trim().min(2),
        email: z.string().trim().email(),
        department_code: z.string().trim().min(1),
        year: z.union([z.number(), z.string()]).optional(),
        section: z.string().trim().optional(),
      })
    ),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid student import file format.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const currentSem = db.semesters.find((s) => s.is_current) || db.semesters[0];
  let imported = 0;
  const skipped: string[] = [];

  for (const row of parsed.data.rows) {
    const dept = db.departments.find((d) => d.code.toLowerCase() === row.department_code.toLowerCase());
    if (!dept) {
      skipped.push(`${row.roll_number}: Unknown department code "${row.department_code}".`);
      continue;
    }
    const exists = db.profiles.some(
      (p) =>
        p.email.toLowerCase() === row.email.toLowerCase() ||
        p.identifier.toLowerCase() === row.roll_number.toLowerCase()
    );
    if (exists) {
      skipped.push(`${row.roll_number}: Already exists.`);
      continue;
    }
    const profileId = createId('prof');
    const studentId = createId('stu');
    const now = new Date().toISOString();
    const yr = Math.min(4, Math.max(1, Number(row.year) || 1));

    // Imported accounts start unclaimed so each student sets their own password securely
    db.profiles.push({
      id: profileId,
      email: row.email.toLowerCase(),
      identifier: row.roll_number.toUpperCase(),
      full_name: row.full_name,
      role: 'student',
      password_hash: '',
      password_salt: '',
      password_claimed: false,
      avatar_url: '',
      phone: '',
      active: true,
      created_at: now,
      updated_at: now,
    });
    db.students.push({
      id: studentId,
      profile_id: profileId,
      roll_number: row.roll_number.toUpperCase(),
      hall_ticket_number: (row.hall_ticket_number || row.roll_number).toUpperCase(),
      department_id: dept.id,
      branch: `B.E. ${dept.name}`,
      year: yr,
      current_semester_id: currentSem.id,
      admission_year: new Date().getFullYear() - (yr - 1),
      section: (row.section || 'A').toUpperCase(),
      status: 'active',
    });
    imported += 1;
  }

  addAuditLog(db, prof, 'STUDENTS_BULK_IMPORT', 'student', 'bulk', `Imported ${imported} students (${skipped.length} skipped).`);
  saveDb(db);
  res.json({ imported, skipped });
});

// FACULTY CRUD & ASSIGNMENTS
app.get('/api/admin/faculty', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const faculty = db.faculty.map((f) => {
    const prof = db.profiles.find((p) => p.id === f.profile_id);
    const dept = db.departments.find((d) => d.id === f.department_id);
    const assignments = db.faculty_subject_assignments
      .filter((a) => a.faculty_id === f.id)
      .map((a) => {
        const sub = db.subjects.find((s) => s.id === a.subject_id);
        const sem = db.semesters.find((s) => s.id === a.semester_id);
        return {
          ...a,
          subject_code: sub?.code ?? '',
          subject_name: sub?.name ?? '',
          semester_label: sem?.label ?? '',
        };
      });
    return {
      ...f,
      full_name: prof?.full_name ?? '',
      email: prof?.email ?? '',
      phone: prof?.phone ?? '',
      department_code: dept?.code ?? '',
      department_name: dept?.name ?? '',
      assignments,
    };
  });
  res.json({ faculty });
});

app.post('/api/admin/faculty', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email(),
    employee_code: z.string().trim().min(2).max(30),
    department_id: z.string().min(1),
    designation: z.string().trim().min(2).max(80),
    specialization: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(30).optional(),
    initial_password: z.string().min(8).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all faculty fields (optional password min 8 characters).' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const dup = db.profiles.find(
    (p) =>
      p.email.toLowerCase() === parsed.data.email.toLowerCase() ||
      p.identifier.toLowerCase() === parsed.data.employee_code.toLowerCase()
  );
  if (dup) {
    res.status(409).json({ error: 'Faculty email or employee code already exists.' });
    return;
  }
  const profileId = createId('prof');
  const facId = createId('fac');
  const initialPassword = parsed.data.initial_password || generateTemporaryPassword();
  const { hash, salt } = hashPassword(initialPassword);
  const now = new Date().toISOString();

  db.profiles.push({
    id: profileId,
    email: parsed.data.email.toLowerCase(),
    identifier: parsed.data.employee_code.toUpperCase(),
    full_name: parsed.data.full_name,
    role: 'faculty',
    password_hash: hash,
    password_salt: salt,
    password_claimed: true,
    avatar_url: '',
    phone: parsed.data.phone ?? '',
    active: true,
    created_at: now,
    updated_at: now,
  });
  db.faculty.push({
    id: facId,
    profile_id: profileId,
    employee_code: parsed.data.employee_code.toUpperCase(),
    department_id: parsed.data.department_id,
    designation: parsed.data.designation,
    specialization: parsed.data.specialization,
    status: 'active',
  });
  addAuditLog(db, prof, 'FACULTY_CREATED', 'faculty', facId, `Added faculty ${parsed.data.full_name}.`);
  saveDb(db);
  res.status(201).json({ id: facId, temporary_password: parsed.data.initial_password ? undefined : initialPassword });
});

app.put('/api/admin/faculty/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email(),
    employee_code: z.string().trim().min(2).max(30).optional(),
    department_id: z.string().min(1),
    designation: z.string().trim().min(2).max(80),
    specialization: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(30).optional(),
    status: z.enum(['active', 'inactive']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid faculty update details.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.id === req.params.id);
  if (!fac) {
    res.status(404).json({ error: 'Faculty member not found.' });
    return;
  }
  if (!db.departments.some((d) => d.id === parsed.data.department_id)) {
    res.status(400).json({ error: 'Selected department does not exist.' });
    return;
  }

  const nextEmail = parsed.data.email.toLowerCase();
  const nextCode = (parsed.data.employee_code || fac.employee_code).toUpperCase();
  const conflict = db.profiles.find(
    (p) =>
      p.id !== fac.profile_id &&
      (p.email.toLowerCase() === nextEmail || p.identifier.toLowerCase() === nextCode.toLowerCase())
  );
  if (conflict) {
    res.status(409).json({ error: 'Another user already uses that email or employee code.' });
    return;
  }

  const facProf = db.profiles.find((p) => p.id === fac.profile_id);
  if (facProf) {
    facProf.full_name = parsed.data.full_name;
    facProf.email = nextEmail;
    facProf.identifier = nextCode;
    facProf.phone = parsed.data.phone ?? facProf.phone;
    facProf.active = parsed.data.status === 'active';
    facProf.updated_at = new Date().toISOString();
  }
  fac.employee_code = nextCode;
  fac.department_id = parsed.data.department_id;
  fac.designation = parsed.data.designation;
  fac.specialization = parsed.data.specialization;
  fac.status = parsed.data.status;

  addAuditLog(db, prof, 'FACULTY_UPDATED', 'faculty', fac.id, `Updated details for faculty ${fac.employee_code} (${parsed.data.full_name}).`);
  saveDb(db);
  res.json({ ok: true, faculty: fac });
});

app.delete('/api/admin/faculty/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const fac = db.faculty.find((f) => f.id === req.params.id);
  if (!fac) {
    res.status(404).json({ error: 'Faculty member not found.' });
    return;
  }
  fac.status = 'inactive';
  const facProf = db.profiles.find((p) => p.id === fac.profile_id);
  if (facProf) facProf.active = false;
  addAuditLog(db, prof, 'FACULTY_DEACTIVATED', 'faculty', fac.id, `Deactivated faculty ${fac.employee_code}.`);
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/admin/users/issue-reset-code', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ identifier: z.string().trim().min(2).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid student or faculty ID.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const needle = parsed.data.identifier.toLowerCase();
  const target = db.profiles.find(
    (p) => p.active && (p.identifier.toLowerCase() === needle || p.email.toLowerCase() === needle)
  );
  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }
  const rawCode = crypto.randomBytes(5).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString();
  db.password_reset_tokens.push({
    token_hash: hashResetToken(rawCode),
    profile_id: target.id,
    expires_at: expiresAt,
    used: false,
  });
  addAuditLog(db, prof, 'RESET_CODE_ISSUED', 'profile', target.id, `Admin issued one-time reset code for ${target.identifier}.`);
  saveDb(db);
  res.json({ reset_code: rawCode, expires_at: expiresAt, identifier: target.identifier });
});

app.post('/api/admin/faculty/assignments', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    faculty_id: z.string().min(1),
    subject_id: z.string().min(1),
    semester_id: z.string().min(1),
    section: z.string().trim().min(1).max(5),
    can_enter_internal: z.boolean(),
    can_enter_external: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subject assignment details.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const sem = db.semesters.find((s) => s.id === parsed.data.semester_id);
  if (!sem) {
    res.status(404).json({ error: 'Semester not found.' });
    return;
  }
  const assignment = {
    id: createId('fsa'),
    faculty_id: parsed.data.faculty_id,
    subject_id: parsed.data.subject_id,
    academic_year_id: sem.academic_year_id,
    semester_id: sem.id,
    section: parsed.data.section.toUpperCase(),
    can_enter_internal: parsed.data.can_enter_internal,
    can_enter_external: parsed.data.can_enter_external,
  };
  db.faculty_subject_assignments.push(assignment);
  const sub = db.subjects.find((s) => s.id === assignment.subject_id);
  addAuditLog(db, prof, 'FACULTY_ASSIGNED', 'faculty_subject_assignments', assignment.id, `Assigned ${sub?.code ?? assignment.subject_id} (Section ${assignment.section}).`);
  saveDb(db);
  res.status(201).json({ assignment });
});

app.delete('/api/admin/faculty/assignments/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  db.faculty_subject_assignments = db.faculty_subject_assignments.filter((a) => a.id !== req.params.id);
  addAuditLog(db, prof, 'FACULTY_UNASSIGNED', 'faculty_subject_assignments', req.params.id, `Removed subject assignment.`);
  saveDb(db);
  res.json({ ok: true });
});

// SUBJECTS CRUD
app.get('/api/admin/subjects', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  res.json({
    subjects: db.subjects.map((sub) => ({
      ...sub,
      department_code: db.departments.find((d) => d.id === sub.department_id)?.code ?? '',
    })),
    departments: db.departments,
  });
});

const subjectSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  department_id: z.string().min(1),
  semester_number: z.number().int().min(1).max(8),
  credits: z.number().min(0.5).max(10),
  internal_max: z.number().min(0).max(100),
  external_max: z.number().min(0).max(100),
  pass_internal_min: z.number().min(0).max(100),
  pass_external_min: z.number().min(0).max(100),
  pass_total_min: z.number().min(0).max(200),
  subject_type: z.enum(['theory', 'lab', 'project']),
});

app.post('/api/admin/subjects', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const parsed = subjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all subject fields with valid credit and marks limits.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const subject = { id: createId('sub'), ...parsed.data, code: parsed.data.code.toUpperCase() };
  db.subjects.push(subject);
  addAuditLog(db, prof, 'SUBJECT_CREATED', 'subject', subject.id, `Created subject ${subject.code} — ${subject.name}.`);
  saveDb(db);
  res.status(201).json({ subject });
});

app.put('/api/admin/subjects/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const parsed = subjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subject configuration.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const sub = db.subjects.find((s) => s.id === req.params.id);
  if (!sub) {
    res.status(404).json({ error: 'Subject not found.' });
    return;
  }
  Object.assign(sub, parsed.data, { code: parsed.data.code.toUpperCase() });
  addAuditLog(db, prof, 'SUBJECT_UPDATED', 'subject', sub.id, `Updated subject ${sub.code}.`);
  saveDb(db);
  res.json({ subject: sub });
});

// EXAMINATIONS CRUD & PUBLISH / REVOKE WORKFLOW
app.get('/api/admin/examinations', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const examinations = db.examinations.map((ex) => {
    const sem = db.semesters.find((s) => s.id === ex.semester_id);
    const ay = db.academic_years.find((a) => a.id === ex.academic_year_id);
    const examMarks = db.marks.filter((m) => m.examination_id === ex.id);
    const submitted = examMarks.filter((m) => m.status === 'submitted').length;
    const approved = examMarks.filter((m) => m.status === 'approved').length;
    const published = examMarks.filter((m) => m.status === 'published').length;
    const draft = examMarks.filter((m) => m.status === 'draft').length;
    return {
      ...ex,
      semester_label: sem?.label ?? '',
      semester_number: sem?.number ?? 0,
      academic_year_label: ay?.label ?? '',
      marks_counts: { total: examMarks.length, draft, submitted, approved, published },
    };
  });
  res.json({ examinations, semesters: db.semesters, academic_years: db.academic_years });
});

app.post('/api/admin/examinations', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(3).max(140),
    academic_year_id: z.string().min(1),
    semester_id: z.string().min(1),
    exam_type: z.enum(['regular', 'supplementary']),
    start_date: z.string().min(4),
    end_date: z.string().min(4),
    memo_prefix: z.string().trim().min(2).max(20).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all examination fields.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const exam = {
    id: createId('exam'),
    ...parsed.data,
    status: 'marks_entry' as const,
    published_at: null,
    published_by_id: null,
    memo_prefix: (parsed.data.memo_prefix || `CR-${new Date().getFullYear()}`).toUpperCase(),
  };
  db.examinations.push(exam);
  addAuditLog(db, prof, 'EXAM_CREATED', 'examination', exam.id, `Created examination "${exam.name}".`);
  saveDb(db);
  res.status(201).json({ examination: exam });
});

app.put('/api/admin/examinations/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    status: z.enum(['draft', 'marks_entry', 'review', 'approved']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status update.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const exam = db.examinations.find((e) => e.id === req.params.id);
  if (!exam) {
    res.status(404).json({ error: 'Examination not found.' });
    return;
  }
  if (exam.status === 'published') {
    res.status(400).json({ error: 'Use the Revoke workflow before modifying a published examination.' });
    return;
  }
  const prev = exam.status;
  exam.status = parsed.data.status;
  addAuditLog(db, prof, 'EXAM_STATUS_CHANGED', 'examination', exam.id, `Changed "${exam.name}" status from ${prev} to ${exam.status}.`);
  saveDb(db);
  res.json({ examination: exam });
});

app.post('/api/admin/examinations/:id/publish', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const exam = db.examinations.find((e) => e.id === req.params.id);
  if (!exam) {
    res.status(404).json({ error: 'Examination not found.' });
    return;
  }
  const examMarks = db.marks.filter((m) => m.examination_id === exam.id);
  const incomplete = examMarks.filter((m) => m.internal_marks === null || m.external_marks === null);
  if (examMarks.length === 0) {
    res.status(400).json({ error: 'No marks exist for this examination yet.' });
    return;
  }
  if (incomplete.length > 0 && !req.body?.force_complete_only) {
    res.status(400).json({
      error: `${incomplete.length} mark record(s) still have missing internal/external values. Complete all marks before publishing.`,
    });
    return;
  }

  const now = new Date().toISOString();
  for (const m of examMarks) {
    if (m.internal_marks !== null && m.external_marks !== null) {
      m.total_marks = roundTo(m.internal_marks + m.external_marks, 2);
      m.status = 'published';
      m.approved_by_id = m.approved_by_id || prof.id;
      m.approved_at = m.approved_at || now;
      m.updated_at = now;
    }
  }
  exam.status = 'published';
  exam.published_at = now;
  exam.published_by_id = prof.id;

  const studentCount = recomputePublishedResultsForExam(db, exam.id, prof.id);

  db.notifications.unshift({
    id: createId('notif'),
    user_profile_id: null,
    target_role: 'student',
    title: `Official Results Published: ${exam.name}`,
    message: `Your official results for ${exam.name} have been published. Digital marks memos are now available for download.`,
    category: 'result_published',
    related_exam_id: exam.id,
    read_by: [],
    created_at: now,
  });

  addAuditLog(
    db,
    prof,
    'EXAM_PUBLISHED',
    'examination',
    exam.id,
    `Published ${exam.name} officially for ${studentCount} student(s).`,
    null,
    { status: 'published', students: studentCount }
  );
  saveDb(db);
  res.json({ message: `Officially published results for ${studentCount} student(s).`, students: studentCount });
});

app.post('/api/admin/examinations/:id/revoke', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ reason: z.string().trim().min(5).max(300) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a clear justification for revoking published results.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const exam = db.examinations.find((e) => e.id === req.params.id);
  if (!exam || exam.status !== 'published') {
    res.status(400).json({ error: 'Only published examinations can be revoked.' });
    return;
  }
  exam.status = 'review';
  exam.published_at = null;
  for (const r of db.results) {
    if (r.examination_id === exam.id) r.is_revoked = true;
  }
  for (const m of db.marks) {
    if (m.examination_id === exam.id && m.status === 'published') m.status = 'approved';
  }
  addAuditLog(
    db,
    prof,
    'EXAM_REVOKED',
    'examination',
    exam.id,
    `Revoked publication of ${exam.name}. Reason: ${parsed.data.reason}`,
    { status: 'published' },
    { status: 'review', reason: parsed.data.reason }
  );
  saveDb(db);
  res.json({ message: `Publication revoked. "${exam.name}" returned to authorized review.` });
});

// SUBMISSIONS REVIEW (APPROVE / REJECT / EDIT)
app.get('/api/admin/submissions', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const groups = new Map<string, { exam_id: string; subject_id: string; marks: MarkRecord[] }>();

  for (const m of db.marks) {
    const key = `${m.examination_id}::${m.subject_id}`;
    const g = groups.get(key) || { exam_id: m.examination_id, subject_id: m.subject_id, marks: [] };
    g.marks.push(m);
    groups.set(key, g);
  }

  const submissions = Array.from(groups.values())
    .map((g) => {
      const exam = db.examinations.find((e) => e.id === g.exam_id);
      const sub = db.subjects.find((s) => s.id === g.subject_id);
      const sem = exam ? db.semesters.find((s) => s.id === exam.semester_id) : null;
      const rows = g.marks
        .map((m) => {
          const stu = db.students.find((s) => s.id === m.student_id);
          const stuProf = stu ? db.profiles.find((p) => p.id === stu.profile_id) : null;
          const evaluated =
            sub && m.internal_marks !== null && m.external_marks !== null
              ? evaluateSubjectMark(sub, m.internal_marks, m.external_marks, db.grades, db.institution_settings)
              : null;
          return {
            mark_id: m.id,
            student_id: m.student_id,
            roll_number: stu?.roll_number ?? '',
            student_name: stuProf?.full_name ?? '',
            internal_marks: m.internal_marks,
            external_marks: m.external_marks,
            total_marks: m.total_marks,
            status: m.status,
            remarks: m.remarks,
            grade: evaluated?.grade ?? '—',
            passed: evaluated?.passed ?? null,
          };
        })
        .sort((a, b) => a.roll_number.localeCompare(b.roll_number));

      const missingCount = rows.filter((r) => r.internal_marks === null || r.external_marks === null).length;
      const status = rows.every((r) => r.status === 'published')
        ? 'published'
        : rows.every((r) => r.status === 'approved')
        ? 'approved'
        : rows.some((r) => r.status === 'submitted')
        ? 'submitted'
        : rows.some((r) => r.status === 'rejected')
        ? 'rejected'
        : 'draft';

      return {
        key: `${g.exam_id}::${g.subject_id}`,
        examination_id: g.exam_id,
        examination_name: exam?.name ?? '',
        exam_status: exam?.status ?? 'draft',
        semester_label: sem?.label ?? '',
        subject_id: g.subject_id,
        subject_code: sub?.code ?? '',
        subject_name: sub?.name ?? '',
        internal_max: sub?.internal_max ?? 40,
        external_max: sub?.external_max ?? 60,
        credits: sub?.credits ?? 0,
        status,
        missing_count: missingCount,
        total_students: rows.length,
        rows,
      };
    })
    .sort((a, b) => {
      const order: Record<string, number> = { submitted: 0, draft: 1, rejected: 2, approved: 3, published: 4 };
      return (order[a.status] ?? 5) - (order[b.status] ?? 5);
    });

  res.json({ submissions });
});

app.post('/api/admin/submissions/review', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    examination_id: z.string().min(1),
    subject_id: z.string().min(1),
    decision: z.enum(['approve', 'reject']),
    remarks: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review action.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const marks = db.marks.filter(
    (m) => m.examination_id === parsed.data.examination_id && m.subject_id === parsed.data.subject_id
  );
  if (marks.length === 0) {
    res.status(404).json({ error: 'No marks found for this submission.' });
    return;
  }
  if (parsed.data.decision === 'approve') {
    const missing = marks.filter((m) => m.internal_marks === null || m.external_marks === null);
    if (missing.length > 0) {
      res.status(400).json({ error: `Cannot approve: ${missing.length} record(s) are missing marks.` });
      return;
    }
  }
  const now = new Date().toISOString();
  for (const m of marks) {
    if (m.status === 'published') continue;
    m.status = parsed.data.decision === 'approve' ? 'approved' : 'rejected';
    m.approved_by_id = parsed.data.decision === 'approve' ? prof.id : null;
    m.approved_at = parsed.data.decision === 'approve' ? now : null;
    if (parsed.data.remarks) m.remarks = parsed.data.remarks;
    m.updated_at = now;
  }
  const sub = db.subjects.find((s) => s.id === parsed.data.subject_id);
  addAuditLog(
    db,
    prof,
    parsed.data.decision === 'approve' ? 'SUBMISSION_APPROVED' : 'SUBMISSION_REJECTED',
    'marks',
    sub?.code ?? parsed.data.subject_id,
    `${parsed.data.decision === 'approve' ? 'Approved' : 'Returned for revision'} marks for ${sub?.code ?? ''}. ${parsed.data.remarks ?? ''}`
  );
  saveDb(db);
  res.json({
    message:
      parsed.data.decision === 'approve'
        ? `Approved ${sub?.code ?? 'subject'} marks.`
        : `Returned ${sub?.code ?? 'subject'} marks to faculty for revision.`,
  });
});

app.put('/api/admin/marks/:markId', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    internal_marks: z.number().min(0).nullable(),
    external_marks: z.number().min(0).nullable(),
    remarks: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid marks values.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const mark = db.marks.find((m) => m.id === req.params.markId);
  if (!mark) {
    res.status(404).json({ error: 'Mark record not found.' });
    return;
  }
  const sub = db.subjects.find((s) => s.id === mark.subject_id)!;
  if (parsed.data.internal_marks !== null && parsed.data.internal_marks > sub.internal_max) {
    res.status(400).json({ error: `Internal marks cannot exceed ${sub.internal_max}.` });
    return;
  }
  if (parsed.data.external_marks !== null && parsed.data.external_marks > sub.external_max) {
    res.status(400).json({ error: `External marks cannot exceed ${sub.external_max}.` });
    return;
  }
  const before = { internal: mark.internal_marks, external: mark.external_marks };
  mark.internal_marks = parsed.data.internal_marks;
  mark.external_marks = parsed.data.external_marks;
  mark.total_marks =
    mark.internal_marks !== null && mark.external_marks !== null
      ? roundTo(mark.internal_marks + mark.external_marks, 2)
      : null;
  if (parsed.data.remarks !== undefined) mark.remarks = parsed.data.remarks;
  mark.updated_at = new Date().toISOString();

  if (mark.status === 'published') {
    recomputePublishedResultsForExam(db, mark.examination_id, prof.id);
  }
  const stu = db.students.find((s) => s.id === mark.student_id);
  addAuditLog(
    db,
    prof,
    'ADMIN_MARK_UPDATED',
    'marks',
    `${stu?.roll_number ?? ''}:${sub.code}`,
    `Admin updated marks for ${stu?.roll_number ?? ''} in ${sub.code}.`,
    before,
    { internal: mark.internal_marks, external: mark.external_marks }
  );
  saveDb(db);
  res.json({ mark });
});

// SETTINGS & GRADING SCALE
app.get('/api/admin/settings', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  res.json({
    institution: db.institution_settings,
    grades: [...db.grades].sort((a, b) => a.sort_order - b.sort_order),
  });
});

app.put('/api/admin/settings', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    institution: z.object({
      name: z.string().trim().min(3).max(160),
      short_name: z.string().trim().min(2).max(20),
      affiliation: z.string().trim().min(2).max(200),
      address: z.string().trim().min(2).max(200),
      grading_scale_name: z.string().trim().min(2).max(120),
      sgpa_rounding_decimals: z.number().int().min(1).max(3),
      allow_external_marks_by_faculty: z.boolean(),
      pass_percentage_formula: z.enum(['total_and_component_min', 'total_only']),
      controller_name: z.string().trim().min(2).max(100),
    }),
    grades: z
      .array(
        z.object({
          id: z.string(),
          code: z.string().trim().min(1).max(6),
          label: z.string().trim().min(1).max(40),
          min_percentage: z.number().min(0).max(100),
          max_percentage: z.number().min(0).max(100),
          grade_points: z.number().min(0).max(10),
          is_pass: z.boolean(),
          sort_order: z.number().int(),
        })
      )
      .min(2),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid institution or grading scale configuration.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  db.institution_settings = parsed.data.institution;
  db.grades = parsed.data.grades;

  // Recompute all published exams so SGPA/CGPA reflect configured rules accurately
  for (const exam of db.examinations) {
    if (exam.status === 'published') {
      recomputePublishedResultsForExam(db, exam.id, exam.published_by_id || prof.id);
    }
  }
  addAuditLog(db, prof, 'GRADING_CONFIG_UPDATED', 'institution_settings', 'global', 'Updated institution grading scale and rounding policy.');
  saveDb(db);
  res.json({ institution: db.institution_settings, grades: db.grades });
});

// CORRECTION REQUESTS
app.get('/api/admin/corrections', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const requests = db.result_correction_requests
    .map((c) => {
      const stu = db.students.find((s) => s.id === c.student_id);
      const stuProf = stu ? db.profiles.find((p) => p.id === stu.profile_id) : null;
      const sub = db.subjects.find((s) => s.id === c.subject_id);
      const exam = db.examinations.find((e) => e.id === c.examination_id);
      return {
        ...c,
        roll_number: stu?.roll_number ?? '',
        student_name: stuProf?.full_name ?? '',
        subject_code: sub?.code ?? '',
        subject_name: sub?.name ?? '',
        internal_max: sub?.internal_max ?? 40,
        external_max: sub?.external_max ?? 60,
        examination_name: exam?.name ?? '',
      };
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  res.json({ requests });
});

app.post('/api/admin/corrections/:id/review', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    decision: z.enum(['approved', 'rejected']),
    admin_notes: z.string().trim().max(300),
    new_internal: z.number().min(0).nullable().optional(),
    new_external: z.number().min(0).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review decision.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const reqItem = db.result_correction_requests.find((c) => c.id === req.params.id);
  if (!reqItem) {
    res.status(404).json({ error: 'Correction request not found.' });
    return;
  }
  const stu = db.students.find((s) => s.id === reqItem.student_id);
  const sub = db.subjects.find((s) => s.id === reqItem.subject_id);
  const now = new Date().toISOString();

  reqItem.status = parsed.data.decision;
  reqItem.admin_notes = parsed.data.admin_notes;
  reqItem.reviewed_by_id = prof.id;
  reqItem.reviewed_at = now;

  if (parsed.data.decision === 'approved') {
    const mark = db.marks.find(
      (m) =>
        m.student_id === reqItem.student_id &&
        m.subject_id === reqItem.subject_id &&
        m.examination_id === reqItem.examination_id
    );
    if (mark && sub) {
      const nextInt = parsed.data.new_internal ?? mark.internal_marks;
      const nextExt = parsed.data.new_external ?? mark.external_marks;
      if (nextInt !== null && nextInt > sub.internal_max) {
        res.status(400).json({ error: `Internal marks cannot exceed ${sub.internal_max}.` });
        return;
      }
      if (nextExt !== null && nextExt > sub.external_max) {
        res.status(400).json({ error: `External marks cannot exceed ${sub.external_max}.` });
        return;
      }
      mark.internal_marks = nextInt;
      mark.external_marks = nextExt;
      mark.total_marks = nextInt !== null && nextExt !== null ? roundTo(nextInt + nextExt, 2) : null;
      mark.updated_at = now;
      reqItem.proposed_internal = nextInt;
      reqItem.proposed_external = nextExt;
      recomputePublishedResultsForExam(db, reqItem.examination_id, prof.id);
    }
  }

  if (stu) {
    db.notifications.unshift({
      id: createId('notif'),
      user_profile_id: stu.profile_id,
      target_role: 'student',
      title: `Revaluation ${parsed.data.decision === 'approved' ? 'Approved' : 'Updated'}: ${sub?.code ?? ''}`,
      message:
        parsed.data.admin_notes ||
        `Your revaluation request for ${sub?.name ?? 'your subject'} has been ${parsed.data.decision}.`,
      category: 'revaluation',
      related_exam_id: reqItem.examination_id,
      read_by: [],
      created_at: now,
    });
  }

  addAuditLog(
    db,
    prof,
    `CORRECTION_${parsed.data.decision.toUpperCase()}`,
    'result_correction_requests',
    reqItem.id,
    `${parsed.data.decision} revaluation request for ${stu?.roll_number ?? ''} (${sub?.code ?? ''}).`
  );
  saveDb(db);
  res.json({ ok: true });
});

// ANNOUNCEMENTS
app.post('/api/admin/notifications', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    target_role: z.enum(['all', 'student', 'faculty']),
    title: z.string().trim().min(3).max(120),
    message: z.string().trim().min(5).max(500),
    category: z.enum(['result_published', 'memo_available', 'revaluation', 'correction', 'announcement']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Complete the notification title and message.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const notif = {
    id: createId('notif'),
    user_profile_id: null,
    target_role: parsed.data.target_role as UserRole | 'all',
    title: parsed.data.title,
    message: parsed.data.message,
    category: parsed.data.category,
    related_exam_id: null,
    read_by: [],
    created_at: new Date().toISOString(),
  };
  db.notifications.unshift(notif);
  addAuditLog(db, prof, 'NOTIFICATION_SENT', 'notifications', notif.id, `Broadcast "${notif.title}" to ${notif.target_role}.`);
  saveDb(db);
  res.status(201).json({ notification: notif });
});

// AUDIT LOGS
app.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  res.json({ logs: db.audit_logs.slice(0, 200) });
});

// =========================================================================
// CAMPUSRESULTS AI AGENT COMMAND CENTER (DATABASE-CONNECTED + AUDITED)
// =========================================================================
function buildAuthorizedAgentContext(db: ReturnType<typeof getDb>, prof: NonNullable<ReturnType<typeof getActor>['prof']>) {
  let ctx: Record<string, unknown> = {
    institution: {
      name: db.institution_settings.name,
      grading_scale_name: db.institution_settings.grading_scale_name,
      sgpa_rounding_decimals: db.institution_settings.sgpa_rounding_decimals,
      pass_rule: db.institution_settings.pass_percentage_formula,
      controller_name: db.institution_settings.controller_name,
    },
    grading_scale: db.grades.map((g) => ({
      code: g.code,
      label: g.label,
      min_percentage: g.min_percentage,
      max_percentage: g.max_percentage,
      grade_points: g.grade_points,
      is_pass: g.is_pass,
    })),
  };

  if (prof.role === 'student') {
    const stu = db.students.find((s) => s.profile_id === prof.id);
    if (!stu) return ctx;
    const published = getStudentPublishedResults(db, stu.id);
    ctx = {
      ...ctx,
      student: {
        name: prof.full_name,
        roll_number: stu.roll_number,
        hall_ticket_number: stu.hall_ticket_number,
        branch: stu.branch,
        year: stu.year,
        section: stu.section,
      },
      officially_published_semesters: published.map((sem) => ({
        semester: sem.semester_label,
        academic_year: sem.academic_year_label,
        examination: sem.examination_name,
        sgpa: sem.sgpa,
        cumulative_cgpa: sem.cumulative_cgpa,
        total_credits: sem.total_credits,
        earned_credits: sem.earned_credits,
        backlog_count: sem.backlog_count,
        pass_status: sem.pass_status,
        subjects: sem.subjects.map((sub) => ({
          code: sub.subject_code,
          name: sub.subject_name,
          credits: sub.credits,
          internal: `${sub.internal_marks}/${sub.internal_max}`,
          external: `${sub.external_marks}/${sub.external_max}`,
          total: `${sub.total_marks}/${sub.max_marks}`,
          grade: sub.grade,
          grade_points: sub.grade_points,
          status: sub.result_status,
        })),
      })),
    };
  } else if (prof.role === 'faculty') {
    const fac = db.faculty.find((f) => f.profile_id === prof.id);
    const assignments = db.faculty_subject_assignments
      .filter((a) => a.faculty_id === fac?.id)
      .map((a) => {
        const sub = db.subjects.find((s) => s.id === a.subject_id);
        return {
          subject_code: sub?.code,
          subject_name: sub?.name,
          section: a.section,
          can_enter_internal: a.can_enter_internal,
          can_enter_external: a.can_enter_external,
        };
      });
    ctx = {
      ...ctx,
      faculty: { name: prof.full_name, employee_code: fac?.employee_code },
      assigned_subjects: assignments,
    };
  } else {
    ctx = {
      ...ctx,
      departments: db.departments.map((d) => ({ code: d.code, name: d.name, hod_name: d.hod_name })),
      semesters: db.semesters.map((s) => ({ number: s.number, label: s.label, is_current: s.is_current })),
      examinations: db.examinations.map((e) => ({ name: e.name, status: e.status, start_date: e.start_date, end_date: e.end_date })),
      counts: {
        active_students: db.students.filter((s) => s.status === 'active').length,
        active_faculty: db.faculty.filter((f) => f.status === 'active').length,
        subjects: db.subjects.length,
        published_examinations: db.examinations.filter((e) => e.status === 'published').length,
        pending_submissions: db.marks.filter((m) => m.status === 'submitted').length,
        pending_corrections: db.result_correction_requests.filter((c) => c.status === 'pending').length,
      },
      analytics_summary: buildAdminAnalytics(db),
    };
  }
  return ctx;
}

app.get('/api/ai/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = db.ai_command_history
    .filter((c) => c.owner_profile_id === prof.id)
    .filter(
      (c) =>
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    )
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map((c) => ({
      id: c.id,
      title: c.title,
      working_department: c.working_department,
      working_semester: c.working_semester,
      message_count: c.messages.length,
      updated_at: c.updated_at,
    }));
  res.json({ conversations: list });
});

app.post('/api/ai/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(1).max(120).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const title = parsed.success && parsed.data.title ? parsed.data.title : 'New AI Command';
  const conv = getOrCreateConversation(db, prof, undefined, title);
  saveDb(db);
  res.status(201).json({ conversation: conv });
});

app.get('/api/ai/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const conv = db.ai_command_history.find(
    (c) => c.id === req.params.id && c.owner_profile_id === prof.id
  );
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const approvals = db.ai_operation_approvals
    .filter((a) => a.conversation_id === conv.id && a.actor_profile_id === prof.id)
    .map(({ mutations_json: _m, ...rest }) => rest);
  const snapshots = db.ai_change_snapshots
    .filter((s) => approvals.some((a) => a.id === s.approval_id))
    .map(({ ops_json: _o, ...rest }) => rest);
  res.json({ conversation: conv, approvals, snapshots });
});

app.delete('/api/ai/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const idx = db.ai_command_history.findIndex(
    (c) => c.id === req.params.id && c.owner_profile_id === prof.id
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  db.ai_command_history.splice(idx, 1);
  saveDb(db);
  res.json({ deleted: true });
});

app.get('/api/ai/history', requireAuth, (req: AuthenticatedRequest, res) => {
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  const logs = db.ai_execution_logs
    .filter((l) => prof.role === 'admin' || l.actor_profile_id === prof.id)
    .slice(0, 80);
  const snapshots = db.ai_change_snapshots
    .filter((s) => prof.role === 'admin' || s.actor_profile_id === prof.id)
    .slice(0, 50)
    .map(({ ops_json: _o, ...rest }) => rest);
  res.json({ logs, snapshots });
});

const handleAgentCommand = async (req: AuthenticatedRequest, res: express.Response) => {
  const schema = z.object({
    question: z.string().trim().min(2).max(2000),
    conversation_id: z.string().trim().optional(),
    auto_apply: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid command or question.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  try {
    const contextObj = buildAuthorizedAgentContext(db, prof);
    const result = await runAutonomousAgentCommand(
      db,
      prof,
      parsed.data.question,
      parsed.data.conversation_id,
      JSON.stringify(contextObj, null, 2),
      Boolean(parsed.data.auto_apply)
    );
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to reach AI Agent service.';
    res.status(502).json({ error: message });
  }
};

app.post('/api/ai/agent/command', requireAuth, (req: AuthenticatedRequest, res) => {
  void handleAgentCommand(req, res);
});

app.post('/api/ai/assistant', requireAuth, (req: AuthenticatedRequest, res) => {
  void handleAgentCommand(req, res);
});

app.post('/api/ai/agent/upload', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    conversation_id: z.string().trim().optional(),
    file_name: z.string().trim().min(1).max(160),
    import_type: z.enum(['marks', 'students', 'subjects']),
    subject_code: z.string().trim().optional(),
    rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid upload payload. Include file rows and import type.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  try {
    const result = stageFileImportPlan(
      db,
      prof,
      parsed.data.conversation_id,
      parsed.data.file_name,
      parsed.data.import_type,
      parsed.data.rows,
      parsed.data.subject_code
    );
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'File validation failed.';
    res.status(400).json({ error: message });
  }
});

app.get('/api/ai/agent/backup', requireAuth, requireRole('admin'), (_req: AuthenticatedRequest, res) => {
  const db = getDb();
  const safeBackup = {
    exported_at: new Date().toISOString(),
    institution_settings: db.institution_settings,
    departments: db.departments,
    academic_years: db.academic_years,
    semesters: db.semesters,
    subjects: db.subjects,
    students: db.students,
    faculty: db.faculty,
    faculty_subject_assignments: db.faculty_subject_assignments,
    examinations: db.examinations,
    marks: db.marks,
    grades: db.grades,
    results: db.results,
    notifications: db.notifications,
    result_correction_requests: db.result_correction_requests,
    audit_logs: db.audit_logs,
    ai_execution_logs: db.ai_execution_logs,
    profiles: db.profiles.map(({ password_hash: _h, password_salt: _s, ...pub }) => pub),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="campusresults-backup.json"');
  res.send(JSON.stringify(safeBackup, null, 2));
});

app.post('/api/ai/agent/apply', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    approval_id: z.string().trim().min(6).max(80),
    elevated_confirmed: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval ID.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  try {
    const result = applyApproval(db, prof, parsed.data.approval_id, Boolean(parsed.data.elevated_confirmed));
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Could not execute approved operation.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/ai/agent/cancel', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ approval_id: z.string().trim().min(6).max(80) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval ID.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  cancelApproval(db, prof, parsed.data.approval_id);
  res.json({ cancelled: true });
});

app.post('/api/ai/agent/revert', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ snapshot_id: z.string().trim().min(6).max(80) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid snapshot ID.' });
    return;
  }
  const { db, prof } = getActor(req);
  if (!prof) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  try {
    const reverted = revertSnapshot(db, prof, parsed.data.snapshot_id);
    res.json({ reverted: true, summary: reverted.summary });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Could not rollback snapshot.';
    res.status(400).json({ error: message });
  }
});

// Global API error handler — prevents stack traces or internals from leaking
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled request error:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  }
});

// =========================================================================
// VITE DEV / PRODUCTION STATIC SERVING
// =========================================================================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`CampusResults server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
