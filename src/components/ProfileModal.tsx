import { useState, type FormEvent } from 'react';
import { X, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import type { AuthSessionUser } from '../types/campus';

interface ProfileModalProps {
  session: AuthSessionUser;
  onClose: () => void;
  onUpdated: (user: AuthSessionUser) => void;
}

export function ProfileModal({ session, onClose, onUpdated }: ProfileModalProps) {
  const [fullName, setFullName] = useState(session.profile.full_name);
  const [phone, setPhone] = useState(session.profile.phone);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingProfile(true);
    try {
      const data = await apiFetch<{ user: AuthSessionUser }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ full_name: fullName.trim(), phone: phone.trim() }),
      });
      onUpdated(data.user);
      setFeedback({ type: 'success', text: 'Profile contact information updated.' });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 6) {
      setFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'New password confirmation does not match.' });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'success', text: res.message });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Password update failed.' });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
      <div className="w-full max-w-lg bg-white rounded-xl border border-[#E2E8F0] shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between shrink-0">
          <h2 className="font-display font-bold text-lg text-[#173B68]">Account Profile &amp; Security</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <div className="flex items-center gap-4 pb-5 border-b border-[#EEF2F6]">
            <Avatar src={session.profile.avatar_url} name={session.profile.full_name} size="xl" />
            <div className="min-w-0">
              <p className="font-display font-bold text-lg text-[#173B68] truncate">
                {session.profile.full_name}
              </p>
              <p className="text-xs text-slate-600 mt-0.5 capitalize">
                {session.profile.role} · <span className="font-mono">{session.profile.identifier}</span>
              </p>
              <p className="text-xs text-slate-500 truncate mt-0.5">{session.profile.email}</p>
            </div>
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2.5 p-3 rounded-lg text-sm border ${
                feedback.type === 'success'
                  ? 'bg-[#E8F7F1] border-[#19A875]/30 text-[#0F5132]'
                  : 'bg-[#FDECEC] border-[#DC4545]/25 text-[#991B1B]'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#19A875]" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC4545]" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <h3 className="font-display font-semibold text-sm text-[#173B68]">Profile Information</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={session.profile.role === 'student'}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
              />
              {session.profile.role === 'student' && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Official student names can only be modified by the Examination Office.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98450 00000"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="h-9 px-4 rounded-lg bg-[#3778D5] hover:bg-[#2862B8] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save details
            </button>
          </form>

          <form onSubmit={handleChangePassword} className="space-y-4 pt-5 border-t border-[#EEF2F6]">
            <h3 className="font-display font-semibold text-sm text-[#173B68]">Change Password</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Current Password</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">New Password</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Confirm Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-sm focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPassword}
              className="h-9 px-4 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {savingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Update password
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
