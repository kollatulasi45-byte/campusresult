import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, ArrowLeft, CheckCircle2, AlertCircle, Loader2, UserPlus, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ASSETS } from '../lib/assets';
import type { AuthSessionUser, Department } from '../types/campus';

interface AuthScreenProps {
  institutionName?: string;
  onAuthenticated: (token: string, user: AuthSessionUser) => void;
}

type AuthMode = 'login' | 'claim' | 'register' | 'forgot' | 'reset';

interface UnclaimedAccount {
  identifier: string;
  full_name: string;
  role: 'student' | 'faculty' | 'admin';
}

const ROLE_DISPLAY: Record<string, string> = {
  admin: 'Admin',
  faculty: 'Faculty',
  student: 'Student',
};

export function AuthScreen({ institutionName, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Student self-registration fields
  const [departments, setDepartments] = useState<Department[]>([]);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regRoll, setRegRoll] = useState('');
  const [regDeptId, setRegDeptId] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Unclaimed preview accounts fetched from server (zero passwords shipped to browser)
  const [unclaimed, setUnclaimed] = useState<UnclaimedAccount[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ unclaimed_accounts: UnclaimedAccount[] }>('/api/auth/setup-status')
      .then((d) => setUnclaimed(d.unclaimed_accounts))
      .catch(() => {});
    apiFetch<{ departments: Department[] }>('/api/config/public')
      .then((d) => {
        setDepartments(d.departments);
        if (d.departments.length > 0) setRegDeptId(d.departments[0].id);
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!identifier.trim() || !password) {
      setError('Please enter your Student/Employee ID or email and password.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthSessionUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      onAuthenticated(data.token, data.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleClaim = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!identifier.trim()) {
      setError('Select or enter the account ID you want to claim.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthSessionUser }>('/api/auth/claim-account', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), new_password: newPassword }),
      });
      onAuthenticated(data.token, data.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not set initial password.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthSessionUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: regName.trim(),
          email: regEmail.trim(),
          roll_number: regRoll.trim(),
          department_id: regDeptId,
          password: regPassword,
        }),
      });
      onAuthenticated(data.token, data.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!identifier.trim()) {
      setError('Please enter your registered email or ID.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      setInfo(res.message);
      setMode('reset');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not submit password reset request.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          reset_code: resetCode.trim(),
          new_password: newPassword,
        }),
      });
      setInfo(res.message);
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setResetCode('');
      setMode('login');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  const selectUnclaimed = (acct: UnclaimedAccount) => {
    setIdentifier(acct.identifier);
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setInfo(null);
    setMode('claim');
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] grid lg:grid-cols-12">
      {/* Left Institutional Architectural Panel */}
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-5 relative overflow-hidden bg-[#173B68]">
        <img
          src={ASSETS.loginCampus}
          alt="Engineering college campus"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#102B4D]/95 via-[#173B68]/60 to-[#173B68]/40" />
        <div className="relative z-10 flex flex-col justify-between p-10 xl:p-12 w-full text-white">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-lg bg-white p-1.5 shadow-sm shrink-0">
              <img
                src={ASSETS.crestLogo}
                alt="CampusResults crest"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <p className="font-display font-bold text-lg tracking-tight leading-tight">CampusResults</p>
              <p className="text-xs text-white/80 leading-tight">Examination &amp; Results Portal</p>
            </div>
          </div>

          <div className="max-w-md space-y-4">
            <h1 className="font-display text-3xl xl:text-4xl font-bold leading-tight text-balance">
              Academic records built for clarity and verification.
            </h1>
            <p className="text-sm text-white/85 leading-relaxed">
              {institutionName || 'Vanguard Institute of Engineering & Technology'} — unified access for students,
              faculty, and examination administrators. View published results, manage internal marks, calculate SGPA and
              CGPA, and download verified marks memos.
            </p>
            <div className="pt-4 border-t border-white/20 grid grid-cols-3 gap-4 text-xs">
              <div>
                <p className="font-display font-semibold text-base text-white tabular-nums">10-Pt</p>
                <p className="text-white/75 mt-0.5">CBCS Grading Scale</p>
              </div>
              <div>
                <p className="font-display font-semibold text-base text-white tabular-nums">3 Roles</p>
                <p className="text-white/75 mt-0.5">Scoped Access</p>
              </div>
              <div>
                <p className="font-display font-semibold text-base text-white tabular-nums">Verified</p>
                <p className="text-white/75 mt-0.5">PDF Marks Memos</p>
              </div>
            </div>
          </div>

          <p className="text-xs text-white/70">
            Secure examination portal · Only officially published results are released to students.
          </p>
        </div>
      </div>

      {/* Right Sign-In Form Panel */}
      <div className="lg:col-span-7 xl:col-span-7 flex flex-col justify-center items-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-md">
          {/* Mobile Brand Mark */}
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="h-10 w-10 rounded-lg bg-white p-1 border border-[#DCE3EC]">
              <img
                src={ASSETS.crestLogo}
                alt="CampusResults crest"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <p className="font-display font-bold text-lg text-[#173B68] leading-tight">CampusResults</p>
              <p className="text-xs text-slate-500">Smart Student Results Portal</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-sm p-7 sm:p-8">
            <div className="mb-6">
              {mode !== 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3778D5] hover:text-[#173B68] mb-3 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to sign in
                </button>
              )}
              <h2 className="font-display text-2xl font-bold text-[#173B68] tracking-tight">
                {mode === 'login' && 'Sign in to CampusResults'}
                {mode === 'claim' && 'Set Initial Password'}
                {mode === 'register' && 'Create Student Account'}
                {mode === 'forgot' && 'Forgot password'}
                {mode === 'reset' && 'Reset your password'}
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {mode === 'login' && 'Use your Student ID, Employee Code, or registered email.'}
                {mode === 'claim' && 'One-time setup to choose a secure password for this account.'}
                {mode === 'register' && 'New registrations are created with standard student access.'}
                {mode === 'forgot' && 'Request a single-use reset code from the Examination Office.'}
                {mode === 'reset' && 'Enter the code issued by your administrator and choose a new password.'}
              </p>
            </div>

            {error && (
              <div className="mb-5 flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FDECEC] border border-[#DC4545]/25 text-sm text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC4545]" />
                <span>{error}</span>
              </div>
            )}

            {info && (
              <div className="mb-5 flex items-start gap-2.5 p-3.5 rounded-lg bg-[#E8F7F1] border border-[#19A875]/30 text-sm text-[#0F5132]">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#19A875]" />
                <span>{info}</span>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="identifier" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Student ID / Employee Code / Email
                  </label>
                  <input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. 22CS101 or name@campus.edu"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5] transition-colors"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setInfo(null);
                      }}
                      className="text-xs font-medium text-[#3778D5] hover:text-[#173B68] transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Sign in
                </button>

                <div className="pt-2 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                      setInfo(null);
                    }}
                    className="inline-flex items-center gap-1 text-[#3778D5] font-medium hover:text-[#173B68] cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Register student account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setInfo(null);
                    }}
                    className="text-slate-500 hover:text-[#173B68] cursor-pointer"
                  >
                    Have a reset code?
                  </button>
                </div>
              </form>
            )}

            {mode === 'claim' && (
              <form onSubmit={handleClaim} className="space-y-4">
                <div>
                  <label htmlFor="claim-id" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Account ID
                  </label>
                  <input
                    id="claim-id"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. ADM-001, FAC-CS-01, or 22CS101"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                  />
                </div>
                <div>
                  <label htmlFor="claim-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Choose Password
                  </label>
                  <input
                    id="claim-pass"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                  />
                </div>
                <div>
                  <label htmlFor="claim-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    id="claim-confirm"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  Set password &amp; sign in
                </button>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    required
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Student ID / Roll No.</label>
                    <input
                      required
                      type="text"
                      value={regRoll}
                      onChange={(e) => setRegRoll(e.target.value)}
                      placeholder="e.g. 24CS110"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] font-mono text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
                    <select
                      value={regDeptId}
                      onChange={(e) => setRegDeptId(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-sm"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">College Email</label>
                  <input
                    required
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="student@campus.edu"
                    className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                  <input
                    required
                    type="password"
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create account
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                <div>
                  <label htmlFor="forgot-id" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Registered Email or ID
                  </label>
                  <input
                    id="forgot-id"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. 22CS101 or name@campus.edu"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  Request reset code
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleReset} className="space-y-4">
                <div>
                  <label htmlFor="reset-id" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Account ID or Email
                  </label>
                  <input
                    id="reset-id"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. 22CS101"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    One-Time Reset Code
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Enter code issued by administrator"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                  />
                </div>
                <div>
                  <label htmlFor="new-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    New Password
                  </label>
                  <input
                    id="new-pass"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                  />
                </div>
                <div>
                  <label htmlFor="confirm-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    id="confirm-pass"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Reset password
                </button>
              </form>
            )}
          </div>

          {/* First-Run Unclaimed Account Setup (no passwords hardcoded or transmitted) */}
          {unclaimed.length > 0 && mode !== 'register' && (
            <div className="mt-6 pt-5 border-t border-[#E2E8F0]">
              <p className="text-xs font-semibold text-slate-600 mb-1">
                First-Run Setup — Claim an Account
              </p>
              <p className="text-[11px] text-slate-500 mb-2.5">
                Select an unclaimed account to set its initial password once.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {unclaimed
                  .filter((a) => ['ADM-001', 'FAC-CS-01', '22CS101', '22CS104'].includes(a.identifier))
                  .map((acct) => (
                    <button
                      key={acct.identifier}
                      type="button"
                      onClick={() => selectUnclaimed(acct)}
                      className="text-left px-3 py-2.5 rounded-lg bg-white border border-[#E2E8F0] hover:border-[#3778D5] hover:bg-[#EBF3FD]/40 transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-[#173B68]">
                        {ROLE_DISPLAY[acct.role] || acct.role}
                        {acct.identifier === '22CS104' ? ' (Backlog)' : ''}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5 truncate">
                        {acct.full_name} · <span className="font-mono">{acct.identifier}</span>
                      </p>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
