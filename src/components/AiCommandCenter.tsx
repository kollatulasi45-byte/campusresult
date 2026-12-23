import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  Send,
  Loader2,
  ShieldCheck,
  AlertCircle,
  Plus,
  Search,
  Trash2,
  CheckCircle2,
  XCircle,
  Undo2,
  ArrowRight,
  Upload,
  Download,
  History,
  MessageSquare,
  Sparkles,
  PanelLeft,
  X,
  AlertTriangle,
  Database,
  Users,
  ClipboardEdit,
  CalendarClock,
  Calculator,
  Megaphone,
  BarChart3,
  FileWarning,
  Sliders,
} from 'lucide-react';
import { apiFetch, getSessionToken } from '../lib/api';
import type {
  AiChangePreviewItem,
  AiExecutionLog,
  AiExecutionStage,
  AiReportTable,
  UserRole,
} from '../types/campus';

const ALL_STAGES: AiExecutionStage[] = [
  'Understanding Command',
  'Fetching Records',
  'Validating Data',
  'Preparing Changes',
  'Awaiting Approval',
  'Executing Operation',
  'Verifying Database',
  'Completed',
];

interface ApprovalDTO {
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

interface SnapshotDTO {
  id: string;
  summary: string;
  affected_count: number;
  changes: AiChangePreviewItem[];
  verified: boolean;
  reverted: boolean;
  created_at: string;
  temporary_credentials?: Array<{ identifier: string; temporary_password: string }>;
}

interface ConversationSummary {
  id: string;
  title: string;
  working_department?: string | null;
  working_semester?: string | null;
  message_count: number;
  updated_at: string;
}

interface MessageView {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  stages?: AiExecutionStage[];
  report?: AiReportTable | null;
  approval?: ApprovalDTO | null;
  snapshot?: SnapshotDTO | null;
}

interface AiCommandCenterProps {
  userRole: UserRole;
  userName: string;
  onDataChanged?: () => void;
}

const ADMIN_CARDS = [
  { icon: Users, title: 'Manage student records', prompt: 'List all students in CSE and show their current semester and status.' },
  { icon: ClipboardEdit, title: 'Update examination marks', prompt: 'Change internal marks of 22CS101 in CS501 to 36.' },
  { icon: CalendarClock, title: 'Create a new semester', prompt: 'Create a new academic year 2026-27 and mark it as current.' },
  { icon: Calculator, title: 'Calculate SGPA and CGPA', prompt: 'Calculate SGPA and CGPA summary for student 22CS101.' },
  { icon: Megaphone, title: 'Publish examination results', prompt: 'Show all examinations and check which ones are ready to publish.' },
  { icon: BarChart3, title: 'Generate academic reports', prompt: 'Generate a department-wise pass percentage report.' },
  { icon: FileWarning, title: 'Find students with backlogs', prompt: 'Find all students with backlogs across published results.' },
  { icon: Sliders, title: 'Update grading regulations', prompt: 'Set SGPA rounding decimals to 3 in institution settings.' },
];

const FACULTY_CARDS = [
  { icon: ClipboardEdit, title: 'Update internal marks', prompt: 'Change internal marks of 22CS101 in CS501 to 36.' },
  { icon: Users, title: 'Bulk adjust section marks', prompt: 'Add 2 bonus internal marks to all students in CS501.' },
  { icon: FileWarning, title: 'Find missing marks', prompt: 'Find all missing marks entries in my assigned subjects.' },
  { icon: CheckCircle2, title: 'Submit subject marks', prompt: 'Submit CS501 marks for admin approval.' },
];

const STUDENT_CARDS = [
  { icon: Calculator, title: 'Check SGPA & CGPA', prompt: 'Calculate my latest SGPA, CGPA, and credits earned.' },
  { icon: Users, title: 'Update my profile', prompt: 'Update my phone number to +91 98765 43210.' },
  { icon: FileWarning, title: 'Request revaluation', prompt: 'Request revaluation for my lowest-scoring published subject.' },
  { icon: BarChart3, title: 'Explain grade trend', prompt: 'Why did my SGPA change compared to my previous semester?' },
];

function downloadReportCsv(report: AiReportTable): void {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    report.columns.map(esc).join(','),
    ...report.rows.map((r) => report.columns.map((c) => esc(r[c])).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function AiCommandCenter({ userRole, userName, onDataChanged }: AiCommandCenterProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'executions'>('chats');
  const [searchQuery, setSearchQuery] = useState('');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [execLogs, setExecLogs] = useState<AiExecutionLog[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotDTO[]>([]);

  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [workingContext, setWorkingContext] = useState<{ dept?: string | null; sem?: string | null }>({});
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [input, setInput] = useState('');
  const [autoApply, setAutoApply] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Per-approval confirmation checkbox state for elevated operations
  const [elevatedChecks, setElevatedChecks] = useState<Record<string, boolean>>({});
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // File Upload dialog
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadType, setUploadType] = useState<'marks' | 'students' | 'subjects'>('marks');
  const [uploadSubjectCode, setUploadSubjectCode] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadSidebarData = useCallback(async () => {
    try {
      const q = searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : '';
      const [convRes, histRes] = await Promise.all([
        apiFetch<{ conversations: ConversationSummary[] }>(`/api/ai/conversations${q}`),
        apiFetch<{ logs: AiExecutionLog[]; snapshots: SnapshotDTO[] }>('/api/ai/history'),
      ]);
      setConversations(convRes.conversations);
      setExecLogs(histRes.logs);
      setSnapshots(histRes.snapshots);
    } catch {
      // ignore initial sidebar background refresh errors
    }
  }, [searchQuery]);

  useEffect(() => {
    void loadSidebarData();
  }, [loadSidebarData]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Animated stage stepper while waiting for Gemini
  useEffect(() => {
    if (!loading) {
      setActiveStageIdx(0);
      return;
    }
    setActiveStageIdx(0);
    const t1 = setTimeout(() => setActiveStageIdx(1), 650);
    const t2 = setTimeout(() => setActiveStageIdx(2), 1600);
    const t3 = setTimeout(() => setActiveStageIdx(3), 2800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [loading]);

  const handleOpenConversation = async (id: string) => {
    setError(null);
    setSidebarOpen(false);
    try {
      const data = await apiFetch<{
        conversation: {
          id: string;
          working_department?: string | null;
          working_semester?: string | null;
          messages: Array<{
            id: string;
            role: 'user' | 'assistant';
            content: string;
            created_at: string;
            stages?: AiExecutionStage[];
            report?: AiReportTable | null;
            approval_id?: string | null;
            snapshot_id?: string | null;
          }>;
        };
        approvals: ApprovalDTO[];
        snapshots: SnapshotDTO[];
      }>(`/api/ai/conversations/${id}`);
      const aprMap = new Map(data.approvals.map((a) => [a.id, a]));
      const snapMap = new Map(data.snapshots.map((s) => [s.id, s]));
      setActiveConvId(data.conversation.id);
      setWorkingContext({ dept: data.conversation.working_department, sem: data.conversation.working_semester });
      setMessages(
        data.conversation.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          created_at: m.created_at,
          stages: m.stages,
          report: m.report,
          approval: m.approval_id ? aprMap.get(m.approval_id) || null : null,
          snapshot: m.snapshot_id ? snapMap.get(m.snapshot_id) || null : null,
        }))
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load conversation.');
    }
  };

  const handleNewConversation = () => {
    setActiveConvId(null);
    setWorkingContext({});
    setMessages([]);
    setError(null);
    setSidebarOpen(false);
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await apiFetch(`/api/ai/conversations/${id}`, { method: 'DELETE' });
      if (activeConvId === id) handleNewConversation();
      void loadSidebarData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete conversation.');
    }
  };

  const sendCommand = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setError(null);
    const optimistic: MessageView = {
      id: `tmp_${Date.now()}`,
      role: 'user',
      content: trimmed,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setInput('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        conversation_id: string;
        conversation_title: string;
        reply: string;
        stages: AiExecutionStage[];
        report: AiReportTable | null;
        approval: ApprovalDTO | null;
        snapshot: SnapshotDTO | null;
      }>('/api/ai/agent/command', {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          conversation_id: activeConvId || undefined,
          auto_apply: autoApply,
        }),
      });
      setActiveConvId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        {
          id: `asst_${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          created_at: new Date().toISOString(),
          stages: res.stages,
          report: res.report,
          approval: res.approval,
          snapshot: res.snapshot,
        },
      ]);
      if (res.snapshot) {
        onDataChanged?.();
      }
      void loadSidebarData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to execute command.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmApproval = async (approval: ApprovalDTO) => {
    setError(null);
    setBusyActionId(approval.id);
    try {
      const res = await apiFetch<{ snapshot: SnapshotDTO; approval: ApprovalDTO }>('/api/ai/agent/apply', {
        method: 'POST',
        body: JSON.stringify({
          approval_id: approval.id,
          elevated_confirmed: Boolean(elevatedChecks[approval.id]),
        }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.approval?.id === approval.id
            ? {
                ...m,
                approval: res.approval,
                snapshot: res.snapshot,
                stages: ALL_STAGES,
              }
            : m
        )
      );
      onDataChanged?.();
      void loadSidebarData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCancelApproval = async (approvalId: string) => {
    setError(null);
    setBusyActionId(approvalId);
    try {
      await apiFetch('/api/ai/agent/cancel', {
        method: 'POST',
        body: JSON.stringify({ approval_id: approvalId }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.approval?.id === approvalId ? { ...m, approval: { ...m.approval, status: 'cancelled' } } : m
        )
      );
      void loadSidebarData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not cancel operation.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRollbackSnapshot = async (snapshotId: string) => {
    setError(null);
    setBusyActionId(snapshotId);
    try {
      await apiFetch('/api/ai/agent/revert', {
        method: 'POST',
        body: JSON.stringify({ snapshot_id: snapshotId }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.snapshot?.id === snapshotId ? { ...m, snapshot: { ...m.snapshot, reverted: true } } : m
        )
      );
      setSnapshots((prev) => prev.map((s) => (s.id === snapshotId ? { ...s, reverted: true } : s)));
      onDataChanged?.();
      void loadSidebarData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleFileUpload = async (file: File) => {
    setError(null);
    setUploadModalOpen(false);
    setLoading(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (rows.length === 0) {
        throw new Error('The uploaded file contains no rows.');
      }
      const res = await apiFetch<{
        conversation_id: string;
        reply: string;
        stages: AiExecutionStage[];
        approval: ApprovalDTO | null;
      }>('/api/ai/agent/upload', {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: activeConvId || undefined,
          file_name: file.name,
          import_type: uploadType,
          subject_code: uploadSubjectCode.trim() || undefined,
          rows,
        }),
      });
      setActiveConvId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: 'user', content: `Uploaded ${file.name} (${uploadType} import, ${rows.length} rows).`, created_at: new Date().toISOString() },
        { id: `a_${Date.now()}`, role: 'assistant', content: res.reply, created_at: new Date().toISOString(), stages: res.stages, approval: res.approval },
      ]);
      void loadSidebarData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const token = getSessionToken();
      const resp = await fetch('/api/ai/agent/backup', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Backup export failed.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `campusresults-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not export backup.');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendCommand(input);
  };

  const suggestedCards = userRole === 'admin' ? ADMIN_CARDS : userRole === 'faculty' ? FACULTY_CARDS : STUDENT_CARDS;

  return (
    <div className="flex flex-col h-[calc(100vh-120px)] min-h-[620px] gap-4">
      {/* Top Brand Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="lg:hidden h-9 w-9 rounded-lg border border-[#CBD5E1] bg-white inline-flex items-center justify-center text-[#173B68] shrink-0 mt-0.5 cursor-pointer"
            aria-label="Toggle command history"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#3778D5]" />
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#173B68] tracking-tight">
                CampusResults AI
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#19A875] shrink-0" />
              <span>Control your entire academic management system through AI.</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {userRole !== 'student' && (
            <label className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-slate-700 inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoApply}
                onChange={(e) => setAutoApply(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#3778D5]"
              />
              <span>Auto-apply low-risk</span>
            </label>
          )}
          {userRole === 'admin' && (
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              Backup
            </button>
          )}
        </div>
      </div>

      {/* Main Split Command Center */}
      <div className="flex-1 flex gap-4 overflow-hidden relative">
        {/* Left Sidebar: Conversation & Execution History */}
        <aside
          className={`${
            sidebarOpen ? 'flex fixed inset-y-0 left-0 z-40 w-72 shadow-2xl p-3 bg-[#F5F7FA]' : 'hidden'
          } lg:flex lg:static lg:w-72 lg:p-0 lg:shadow-none flex-col bg-white rounded-xl border border-[#E2E8F0] overflow-hidden shrink-0`}
        >
          <div className="p-3 border-b border-[#E2E8F0] space-y-2.5 bg-[#FAFBFD]">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleNewConversation}
                className="flex-1 h-9 px-3 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                New Command
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="lg:hidden h-9 w-9 rounded-lg border border-[#CBD5E1] inline-flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#EEF2F6]">
              <button
                type="button"
                onClick={() => setSidebarTab('chats')}
                className={`h-7 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  sidebarTab === 'chats' ? 'bg-white text-[#173B68] shadow-xs' : 'text-slate-600'
                }`}
              >
                <MessageSquare className="h-3 w-3" />
                History
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('executions')}
                className={`h-7 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  sidebarTab === 'executions' ? 'bg-white text-[#173B68] shadow-xs' : 'text-slate-600'
                }`}
              >
                <History className="h-3 w-3" />
                Logs ({execLogs.length})
              </button>
            </div>
            {sidebarTab === 'chats' && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search commands..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-[#CBD5E1] bg-white text-xs focus:outline-none focus:border-[#3778D5]"
                />
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#EEF2F6]">
            {sidebarTab === 'chats' ? (
              conversations.length === 0 ? (
                <p className="p-4 text-xs text-slate-400 text-center">No saved commands yet.</p>
              ) : (
                conversations.map((c) => (
                  <div
                    key={c.id}
                    className={`p-3 flex items-start justify-between gap-2 hover:bg-[#F5F7FA] cursor-pointer ${
                      activeConvId === c.id ? 'bg-[#EBF3FD] border-l-2 border-[#3778D5]' : ''
                    }`}
                    onClick={() => void handleOpenConversation(c.id)}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#173B68] truncate">{c.title}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {c.message_count} msg{c.working_department ? ` · ${c.working_department}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteConversation(c.id);
                      }}
                      className="text-slate-400 hover:text-[#DC4545] p-1 cursor-pointer shrink-0"
                      aria-label="Delete conversation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )
            ) : execLogs.length === 0 ? (
              <p className="p-4 text-xs text-slate-400 text-center">No operations executed yet.</p>
            ) : (
              execLogs.map((log) => {
                const snap = log.snapshot_id ? snapshots.find((s) => s.id === log.snapshot_id) : null;
                return (
                  <div key={log.id} className="p-3 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-[#173B68] leading-snug">{log.operation}</p>
                      <span
                        className={`text-[10px] font-bold uppercase shrink-0 ${
                          log.status === 'verified'
                            ? 'text-[#19A875]'
                            : log.status === 'awaiting_approval'
                            ? 'text-[#F59E0B]'
                            : log.status === 'reverted'
                            ? 'text-slate-400'
                            : log.status === 'failed'
                            ? 'text-[#DC4545]'
                            : 'text-slate-500'
                        }`}
                      >
                        {log.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">{log.summary}</p>
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{log.affected_count} rec · {new Date(log.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                      {snap && !snap.reverted && (
                        <button
                          type="button"
                          disabled={busyActionId === snap.id}
                          onClick={() => void handleRollbackSnapshot(snap.id)}
                          className="text-[#3778D5] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Undo2 className="h-3 w-3" />
                          Rollback
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Main Command Area */}
        <section className="flex-1 bg-white rounded-xl border border-[#E2E8F0] flex flex-col overflow-hidden">
          {workingContext.dept || workingContext.sem ? (
            <div className="px-5 py-2 border-b border-[#EEF2F6] bg-[#FAFBFD] text-[11px] text-slate-600 flex items-center gap-2 shrink-0">
              <span className="font-semibold text-[#173B68]">Session Context:</span>
              {workingContext.dept && <span>Dept: <strong>{workingContext.dept}</strong></span>}
              {workingContext.sem && <span>Sem: <strong>{workingContext.sem}</strong></span>}
            </div>
          ) : null}

          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
            {messages.length === 0 ? (
              <div className="max-w-3xl mx-auto py-6 sm:py-10 text-center space-y-7">
                <div className="space-y-2">
                  <div className="h-12 w-12 rounded-2xl bg-[#173B68] text-white inline-flex items-center justify-center mx-auto shadow-sm">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h2 className="font-display font-bold text-2xl sm:text-3xl text-[#173B68] tracking-tight">
                    Your College. Your Data. One AI Command.
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 max-w-xl mx-auto">
                    Manage your complete academic results system using simple natural language. Hello, {userName}.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-left">
                  {suggestedCards.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.title}
                        type="button"
                        onClick={() => void sendCommand(card.prompt)}
                        className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] hover:bg-[#EBF3FD] hover:border-[#3778D5] transition-colors cursor-pointer space-y-2"
                      >
                        <Icon className="h-4 w-4 text-[#3778D5]" />
                        <p className="text-xs font-bold text-[#173B68]">{card.title}</p>
                        <p className="text-[11px] text-slate-500 leading-snug line-clamp-2">{card.prompt}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[95%] sm:max-w-[85%] space-y-3`}>
                    {/* Execution Stages Bar */}
                    {msg.role === 'assistant' && msg.stages && msg.stages.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                        {msg.stages.map((st, sIdx) => (
                          <span key={st} className="inline-flex items-center gap-1 text-[#19A875]">
                            {sIdx > 0 && <ArrowRight className="h-2.5 w-2.5 text-slate-300" />}
                            <span>{st}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Message Bubble */}
                    <div
                      className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-[#173B68] text-white'
                          : 'bg-[#F5F7FA] text-slate-800 border border-[#E2E8F0]'
                      }`}
                    >
                      <p className={`text-[11px] font-semibold mb-1 ${msg.role === 'user' ? 'text-white/75' : 'text-[#173B68]'}`}>
                        {msg.role === 'user' ? 'You' : 'CampusResults AI Agent'}
                      </p>
                      {msg.content}
                    </div>

                    {/* Structured Report Card */}
                    {msg.report && msg.report.rows.length > 0 && (
                      <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                        <div className="px-4 py-2.5 bg-[#FAFBFD] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-[#173B68]">{msg.report.title}</p>
                          <button
                            type="button"
                            onClick={() => downloadReportCsv(msg.report!)}
                            className="h-7 px-2.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#173B68] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="h-3 w-3" />
                            CSV
                          </button>
                        </div>
                        <div className="overflow-x-auto max-h-64">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-[#F5F7FA] border-b border-[#E2E8F0] text-slate-600 font-semibold">
                                {msg.report.columns.map((c) => (
                                  <th key={c} className="py-2 px-3 text-left whitespace-nowrap">{c}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EEF2F6]">
                              {msg.report.rows.map((r, rIdx) => (
                                <tr key={rIdx} className="hover:bg-[#FAFBFD]">
                                  {msg.report!.columns.map((c) => (
                                    <td key={c} className="py-2 px-3 text-slate-800 whitespace-nowrap font-mono text-[11px]">
                                      {String(r[c] ?? '—')}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Approval Preview Card */}
                    {msg.approval && msg.approval.status !== 'executed' && (
                      <div className="rounded-xl border border-[#3778D5]/35 bg-white overflow-hidden shadow-xs">
                        <div className="px-4 py-3 bg-[#EBF3FD] border-b border-[#3778D5]/20 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[#173B68]">
                              {msg.approval.operation_title} · {msg.approval.target_module}
                            </p>
                            <p className="text-xs text-slate-600 mt-0.5">{msg.approval.summary}</p>
                          </div>
                          <span
                            className={`text-[11px] font-bold uppercase ${
                              msg.approval.status === 'cancelled'
                                ? 'text-slate-500'
                                : msg.approval.risk_level === 'elevated'
                                ? 'text-[#B45309]'
                                : 'text-[#3778D5]'
                            }`}
                          >
                            {msg.approval.status === 'cancelled'
                              ? 'Cancelled'
                              : `${msg.approval.affected_count} record(s)`}
                          </span>
                        </div>

                        {msg.approval.metadata_rows.length > 0 && (
                          <div className="px-4 py-2 bg-[#FAFBFD] border-b border-[#EEF2F6] flex flex-wrap gap-x-5 gap-y-1 text-[11px]">
                            {msg.approval.metadata_rows.map((mr) => (
                              <span key={mr.key} className="text-slate-600">
                                <strong className="text-slate-800">{mr.key}:</strong> {mr.value}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="divide-y divide-[#EEF2F6] max-h-60 overflow-y-auto">
                          {msg.approval.changes.map((chg) => (
                            <div key={chg.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                              <div>
                                <p className="font-semibold text-[#173B68]">{chg.label}</p>
                                <p className="text-slate-500">{chg.field}</p>
                              </div>
                              <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">{chg.before}</span>
                                <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                                <span className="px-2 py-0.5 rounded bg-[#E8F7F1] text-[#0F5132] font-semibold">{chg.after}</span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {msg.approval.status === 'pending' && (
                          <div className="px-4 py-3 bg-[#FAFBFD] border-t border-[#E2E8F0] space-y-3">
                            {msg.approval.requires_elevated_confirmation && (
                              <label className="flex items-start gap-2 text-xs text-[#92400E] bg-[#FEF3C7] border border-[#F59E0B]/40 rounded-lg p-2.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(elevatedChecks[msg.approval.id])}
                                  onChange={(e) =>
                                    setElevatedChecks((p) => ({ ...p, [msg.approval!.id]: e.target.checked }))
                                  }
                                  className="mt-0.5 h-4 w-4 accent-[#B45309]"
                                />
                                <span className="flex items-start gap-1.5">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                  <span>
                                    I confirm this high-impact operation ({msg.approval.affected_count} record update(s)). Changes are snapshotted for rollback and logged to audit history.
                                  </span>
                                </span>
                              </label>
                            )}
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={busyActionId === msg.approval.id}
                                onClick={() => void handleCancelApproval(msg.approval!.id)}
                                className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={
                                  busyActionId === msg.approval.id ||
                                  (msg.approval.requires_elevated_confirmation && !elevatedChecks[msg.approval.id])
                                }
                                onClick={() => void handleConfirmApproval(msg.approval!)}
                                className="h-9 px-4 rounded-lg bg-[#19A875] hover:bg-[#148F63] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {busyActionId === msg.approval.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                                Confirm and Execute
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Verified Snapshot Execution Receipt */}
                    {msg.snapshot && (
                      <div
                        className={`rounded-xl border overflow-hidden ${
                          msg.snapshot.reverted ? 'border-slate-200 bg-slate-50' : 'border-[#19A875]/35 bg-[#F4FBF8]'
                        }`}
                      >
                        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#19A875]/15">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className={`h-4 w-4 shrink-0 ${msg.snapshot.reverted ? 'text-slate-400' : 'text-[#19A875]'}`} />
                            <div>
                              <p className="text-xs font-bold text-[#173B68]">
                                {msg.snapshot.reverted
                                  ? 'Rolled Back to Pre-Change Snapshot'
                                  : `Verified in Database · ${msg.snapshot.affected_count} Record(s) Updated`}
                              </p>
                              <p className="text-[11px] text-slate-600">{msg.snapshot.summary}</p>
                            </div>
                          </div>
                          {!msg.snapshot.reverted && (
                            <button
                              type="button"
                              disabled={busyActionId === msg.snapshot.id}
                              onClick={() => void handleRollbackSnapshot(msg.snapshot!.id)}
                              className="h-8 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {busyActionId === msg.snapshot.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                              Rollback
                            </button>
                          )}
                        </div>
                        {msg.snapshot.temporary_credentials && msg.snapshot.temporary_credentials.length > 0 && (
                          <div className="px-4 py-2.5 bg-white border-b border-[#19A875]/15 text-xs space-y-1">
                            <p className="font-semibold text-[#173B68]">One-time Temporary Password(s) (shown once):</p>
                            {msg.snapshot.temporary_credentials.map((tc) => (
                              <p key={tc.identifier} className="font-mono text-[11px] select-all">
                                {tc.identifier}: <strong>{tc.temporary_password}</strong>
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {/* Live Stage Stepper while processing */}
            {loading && (
              <div className="bg-[#F5F7FA] border border-[#E2E8F0] rounded-xl p-4 space-y-2.5 max-w-xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#173B68]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#3778D5]" />
                  <span>{ALL_STAGES[activeStageIdx]}...</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ALL_STAGES.slice(0, 4).map((st, idx) => (
                    <div
                      key={st}
                      className={`h-1.5 rounded-full transition-colors ${
                        idx <= activeStageIdx ? 'bg-[#3778D5]' : 'bg-slate-200'
                      }`}
                    />
                  ))}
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

          {/* Prompt Composer */}
          <form onSubmit={handleSubmit} className="p-3.5 sm:p-4 border-t border-[#E2E8F0] bg-[#FAFBFD] flex items-center gap-2 shrink-0">
            {userRole !== 'student' && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => setUploadModalOpen(true)}
                  disabled={loading}
                  className="h-11 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold text-[#173B68] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  title="Upload CSV or Excel file"
                >
                  <Upload className="h-4 w-4" />
                  <span className="hidden md:inline">Upload File</span>
                </button>
              </>
            )}
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                userRole === 'student'
                  ? 'Ask about your SGPA, update your phone, or request revaluation...'
                  : 'Command CampusResults AI (e.g. "Change CS501 internal marks of 22CS101 to 36")...'
              }
              disabled={loading}
              className="flex-1 h-11 px-4 rounded-lg border border-[#CBD5E1] bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3778D5]/30 focus:border-[#3778D5]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="h-11 px-4 sm:px-5 rounded-lg bg-[#173B68] hover:bg-[#102B4D] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Execute</span>
            </button>
          </form>
        </section>
      </div>

      {/* Upload File Configuration Modal */}
      {uploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="w-full max-w-md bg-white rounded-xl border border-[#E2E8F0] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#173B68]">Import CSV / Excel via AI Agent</h3>
              <button type="button" onClick={() => setUploadModalOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">File Data Type</label>
                <select
                  value={uploadType}
                  onChange={(e) => setUploadType(e.target.value as 'marks' | 'students' | 'subjects')}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white"
                >
                  <option value="marks">Student Marks (roll_number, subject_code, internal_marks, external_marks)</option>
                  {userRole === 'admin' && (
                    <>
                      <option value="students">Student List (roll_number, full_name, email, department_code, year, section)</option>
                      <option value="subjects">Subject List (code, name, department_code, semester_number, credits)</option>
                    </>
                  )}
                </select>
              </div>
              {uploadType === 'marks' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Default Subject Code (optional if included in sheet)
                  </label>
                  <input
                    type="text"
                    value={uploadSubjectCode}
                    onChange={(e) => setUploadSubjectCode(e.target.value)}
                    placeholder="e.g. CS501"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1]"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setUploadModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-4 rounded-lg bg-[#173B68] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Choose File &amp; Validate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
