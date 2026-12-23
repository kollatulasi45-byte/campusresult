import { useState, useRef, useEffect, type FormEvent } from 'react';
import {
  Send,
  Loader2,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Undo2,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { UserRole } from '../types/campus';

interface ChangePreview {
  id: string;
  label: string;
  field: string;
  before: string;
  after: string;
}

interface PendingPlan {
  plan_id: string;
  summary: string;
  changes: ChangePreview[];
  expires_at: string;
  status: 'pending' | 'applying' | 'cancelled' | 'applied';
}

interface AppliedReceipt {
  undo_id: string;
  summary: string;
  applied_count: number;
  changes: ChangePreview[];
  applied_at: string;
  status: 'applied' | 'reverting' | 'reverted';
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  pendingPlan?: PendingPlan;
  appliedReceipt?: AppliedReceipt;
}

interface AiAssistantPageProps {
  userRole: UserRole;
  userName: string;
  onDataChanged?: () => void;
}

const SUGGESTED_PROMPTS: Record<UserRole, string[]> = {
  student: [
    'Update my phone number to +91 98765 43210',
    'Request revaluation for my lowest-scoring published subject',
    'Why did my SGPA change compared to my previous semester?',
    'Explain how my latest SGPA and CGPA were calculated.',
  ],
  faculty: [
    'Change internal marks of 22CS101 in CS501 to 36',
    'Add 2 bonus internal marks to all students in CS501',
    'Show me current internal marks for CS501',
    'Submit CS501 marks for admin approval',
  ],
  admin: [
    'Update internal marks of 22CS101 in CS501 to 38',
    'Add 2 internal marks to all students in CS501',
    'Set SGPA rounding decimals to 3',
    'Send a notice to all students about the exam schedule update',
  ],
};

export function AiAssistantPage({ userRole, userName, onDataChanged }: AiAssistantPageProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [autoApply, setAutoApply] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setError(null);
    const historyPayload = messages.map((m) => ({ role: m.role, content: m.content }));
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);
    try {
      const data = await apiFetch<{
        reply: string;
        pending_plan: Omit<PendingPlan, 'status'> | null;
        applied_receipt: Omit<AppliedReceipt, 'status'> | null;
      }>('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          history: historyPayload,
          auto_apply: autoApply,
        }),
      });
      const assistantMsg: ChatMessage = {
        role: 'assistant',
        content: data.reply,
        pendingPlan: data.pending_plan ? { ...data.pending_plan, status: 'pending' } : undefined,
        appliedReceipt: data.applied_receipt ? { ...data.applied_receipt, status: 'applied' } : undefined,
      };
      setMessages([...nextMessages, assistantMsg]);
      if (data.applied_receipt) {
        onDataChanged?.();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reach CampusResults AI Agent.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyPlan = async (msgIndex: number, planId: string) => {
    setError(null);
    setMessages((prev) =>
      prev.map((m, i) =>
        i === msgIndex && m.pendingPlan ? { ...m, pendingPlan: { ...m.pendingPlan, status: 'applying' } } : m
      )
    );
    try {
      const res = await apiFetch<{ receipt: Omit<AppliedReceipt, 'status'> }>('/api/ai/agent/apply', {
        method: 'POST',
        body: JSON.stringify({ plan_id: planId }),
      });
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIndex
            ? {
                ...m,
                pendingPlan: m.pendingPlan ? { ...m.pendingPlan, status: 'applied' } : undefined,
                appliedReceipt: { ...res.receipt, status: 'applied' },
              }
            : m
        )
      );
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not apply proposed changes.');
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIndex && m.pendingPlan ? { ...m, pendingPlan: { ...m.pendingPlan, status: 'pending' } } : m
        )
      );
    }
  };

  const handleCancelPlan = async (msgIndex: number, planId: string) => {
    setError(null);
    try {
      await apiFetch('/api/ai/agent/cancel', {
        method: 'POST',
        body: JSON.stringify({ plan_id: planId }),
      });
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIndex && m.pendingPlan ? { ...m, pendingPlan: { ...m.pendingPlan, status: 'cancelled' } } : m
        )
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not cancel plan.');
    }
  };

  const handleRevertChange = async (msgIndex: number, undoId: string) => {
    setError(null);
    setMessages((prev) =>
      prev.map((m, i) =>
        i === msgIndex && m.appliedReceipt
          ? { ...m, appliedReceipt: { ...m.appliedReceipt, status: 'reverting' } }
          : m
      )
    );
    try {
      await apiFetch('/api/ai/agent/revert', {
        method: 'POST',
        body: JSON.stringify({ undo_id: undoId }),
      });
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIndex && m.appliedReceipt
            ? { ...m, appliedReceipt: { ...m.appliedReceipt, status: 'reverted' } }
            : m
        )
      );
      onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not undo change.');
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIndex && m.appliedReceipt
            ? { ...m, appliedReceipt: { ...m.appliedReceipt, status: 'applied' } }
            : m
        )
      );
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
  };

  return (
    <div className="space-y-4 flex flex-col h-[calc(100vh-140px)] min-h-[560px]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#173B68] tracking-tight flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#3778D5]" />
            <span>CampusResults AI Agent</span>
          </h1>
          <p className="text-sm text-slate-600 mt-0.5 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#19A875] shrink-0" />
            <span>
              {userRole === 'student'
                ? 'Query your results, update your profile, or submit revaluation requests by prompt.'
                : userRole === 'faculty'
                ? 'Update internal marks, adjust scores, or submit assigned subject marks by prompt.'
                : 'Modify marks, subjects, grading policies, student details, and notices by prompt.'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <label className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-slate-700 inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoApply}
              onChange={(e) => setAutoApply(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#3778D5]"
            />
            <span>Auto-apply changes</span>
          </label>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New chat
            </button>
          )}
        </div>
      </div>

      {/* Chat & Action Surface */}
      <div className="flex-1 bg-white rounded-xl border border-[#E2E8F0] flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 text-center space-y-6">
              <div>
                <h2 className="font-display font-bold text-lg text-[#173B68]">
                  Hello, {userName}. Tell me what you want to change or inspect.
                </h2>
                <p className="text-sm text-slate-500 mt-1.5">
                  {autoApply
                    ? 'Auto-apply is ON: validated changes save immediately with a one-click Undo button and full audit log.'
                    : 'Review mode is ON: I will preview every Before → After change for your approval before saving.'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                {SUGGESTED_PROMPTS[userRole].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendPrompt(prompt)}
                    className="p-3.5 rounded-lg border border-[#E2E8F0] bg-[#F5F7FA] hover:bg-[#EBF3FD] hover:border-[#3778D5] text-xs font-medium text-[#173B68] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[92%] sm:max-w-[82%] space-y-3 ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#173B68] text-white'
                        : 'bg-[#F5F7FA] text-slate-800 border border-[#E2E8F0]'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-semibold mb-1 ${
                        msg.role === 'user' ? 'text-white/75' : 'text-[#173B68]'
                      }`}
                    >
                      {msg.role === 'user' ? 'You' : 'CampusResults AI Agent'}
                    </p>
                    {msg.content}
                  </div>

                  {/* Pending Proposal Card */}
                  {msg.pendingPlan && msg.pendingPlan.status !== 'applied' && (
                    <div className="rounded-xl border border-[#3778D5]/30 bg-white overflow-hidden shadow-xs">
                      <div className="px-4 py-3 bg-[#EBF3FD] border-b border-[#3778D5]/20 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-[#173B68]">Proposed Internal Changes</p>
                          <p className="text-xs text-slate-600 mt-0.5">{msg.pendingPlan.summary}</p>
                        </div>
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wide ${
                            msg.pendingPlan.status === 'cancelled' ? 'text-slate-500' : 'text-[#3778D5]'
                          }`}
                        >
                          {msg.pendingPlan.status === 'cancelled' ? 'Cancelled' : `${msg.pendingPlan.changes.length} change(s)`}
                        </span>
                      </div>

                      <div className="divide-y divide-[#EEF2F6] max-h-60 overflow-y-auto">
                        {msg.pendingPlan.changes.map((chg) => (
                          <div
                            key={chg.id}
                            className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-[#173B68]">{chg.label}</p>
                              <p className="text-slate-500">{chg.field}</p>
                            </div>
                            <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">{chg.before}</span>
                              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                              <span className="px-2 py-0.5 rounded bg-[#E8F7F1] text-[#0F5132] font-semibold">
                                {chg.after}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {msg.pendingPlan.status !== 'cancelled' && (
                        <div className="px-4 py-3 bg-[#FAFBFD] border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={msg.pendingPlan.status === 'applying'}
                            onClick={() => void handleCancelPlan(idx, msg.pendingPlan!.plan_id)}
                            className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={msg.pendingPlan.status === 'applying'}
                            onClick={() => void handleApplyPlan(idx, msg.pendingPlan!.plan_id)}
                            className="h-9 px-4 rounded-lg bg-[#19A875] hover:bg-[#148F63] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {msg.pendingPlan.status === 'applying' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            Apply Changes
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Applied Receipt Card with One-Click Undo */}
                  {msg.appliedReceipt && (
                    <div
                      className={`rounded-xl border overflow-hidden ${
                        msg.appliedReceipt.status === 'reverted'
                          ? 'border-slate-200 bg-slate-50'
                          : 'border-[#19A875]/35 bg-[#F4FBF8]'
                      }`}
                    >
                      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#19A875]/15">
                        <div className="flex items-center gap-2">
                          <CheckCircle2
                            className={`h-4 w-4 shrink-0 ${
                              msg.appliedReceipt.status === 'reverted' ? 'text-slate-400' : 'text-[#19A875]'
                            }`}
                          />
                          <div>
                            <p className="text-xs font-bold text-[#173B68]">
                              {msg.appliedReceipt.status === 'reverted'
                                ? 'Change Reverted'
                                : `Applied ${msg.appliedReceipt.applied_count} Change(s) · Logged to Audit Trail`}
                            </p>
                            <p className="text-[11px] text-slate-600">{msg.appliedReceipt.summary}</p>
                          </div>
                        </div>

                        {msg.appliedReceipt.status !== 'reverted' && (
                          <button
                            type="button"
                            disabled={msg.appliedReceipt.status === 'reverting'}
                            onClick={() => void handleRevertChange(idx, msg.appliedReceipt!.undo_id)}
                            className="h-8 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {msg.appliedReceipt.status === 'reverting' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Undo2 className="h-3.5 w-3.5" />
                            )}
                            Undo
                          </button>
                        )}
                      </div>
                      <div className="divide-y divide-[#19A875]/10 max-h-48 overflow-y-auto">
                        {msg.appliedReceipt.changes.map((chg) => (
                          <div
                            key={chg.id}
                            className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-slate-700 font-medium">
                              {chg.label} · {chg.field}
                            </span>
                            <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                              {chg.before} → <strong className="text-[#0F5132]">{chg.after}</strong>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-[#F5F7FA] border border-[#E2E8F0] rounded-xl px-4 py-3 text-xs text-slate-600 flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[#3778D5]" />
                Checking records and preparing your request...
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FDECEC] border border-[#DC4545]/25 text-sm text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC4545]" />
              <span>{error}</span>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Prompt Input Form */}
        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-[#E2E8F0] bg-[#FAFBFD] flex items-center gap-2.5 shrink-0"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              userRole === 'student'
                ? 'e.g. Update my phone number or ask why your SGPA changed...'
                : 'e.g. Change internal marks of 22CS101 in CS501 to 36...'
            }
            disabled={loading}
            className="flex-1 h-11 px-4 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="h-11 px-5 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Run Agent</span>
          </button>
        </form>
      </div>
    </div>
  );
}
