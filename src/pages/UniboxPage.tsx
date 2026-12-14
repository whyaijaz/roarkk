import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Send,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { MessageChannel, UniboxThread } from '../types/roark';
import { formatCurrency } from '../utils/metrics';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/primitives';

interface UniboxPageProps {
  threads: UniboxThread[];
  onSendMessage: (threadId: string, body: string, channel: MessageChannel) => Promise<void>;
  onMarkThreadRead: (threadId: string) => Promise<void>;
  onDraftAiReply: (
    threadId: string,
    channel: 'SMS' | 'Email',
  ) => Promise<{
    draft: string;
    rationale: string;
    suggestedSlot: string;
    engine: string;
  }>;
  onCreateThread?: (payload: {
    leadName: string;
    address: string;
    city: string;
    channel: MessageChannel;
    jobValue?: number;
    initialMessage: string;
  }) => Promise<void>;
  onOpenBookings?: () => void;
}

export function UniboxPage({
  threads,
  onSendMessage,
  onMarkThreadRead,
  onDraftAiReply,
  onCreateThread,
  onOpenBookings,
}: UniboxPageProps) {
  const [selectedId, setSelectedId] = useState<string>(threads[0]?.id ?? '');
  const [channelFilter, setChannelFilter] = useState<'All' | MessageChannel>('All');
  const [replyChannel, setReplyChannel] = useState<'SMS' | 'Email'>('SMS');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [aiRationale, setAiRationale] = useState<string | null>(null);
  const [suggestedSlot, setSuggestedSlot] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [threadForm, setThreadForm] = useState({
    leadName: '',
    address: '',
    city: 'Plano, TX',
    channel: 'SMS' as MessageChannel,
    jobValue: '24000',
    initialMessage: '',
  });

  const visibleThreads = useMemo(() => {
    return threads.filter((t) => channelFilter === 'All' || t.channel === channelFilter);
  }, [threads, channelFilter]);

  const activeThread =
    threads.find((t) => t.id === selectedId) ?? visibleThreads[0] ?? threads[0];

  async function handleSelect(thread: UniboxThread) {
    setSelectedId(thread.id);
    setAiError(null);
    setAiRationale(null);
    setSuggestedSlot(null);
    if (thread.unread) {
      await onMarkThreadRead(thread.id);
    }
  }

  async function handleInsertAiDraft() {
    if (!activeThread || draftingAi) return;
    setDraftingAi(true);
    setAiError(null);
    try {
      const res = await onDraftAiReply(activeThread.id, replyChannel);
      setDraft(res.draft);
      setAiRationale(res.rationale || null);
      setSuggestedSlot(res.suggestedSlot || null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI draft.');
    } finally {
      setDraftingAi(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || !draft.trim() || sending) return;
    setSending(true);
    setAiError(null);
    try {
      await onSendMessage(activeThread.id, draft.trim(), replyChannel);
      setDraft('');
      setAiRationale(null);
      setSuggestedSlot(null);
    } finally {
      setSending(false);
    }
  }

  async function handleCreateThread(e: React.FormEvent) {
    e.preventDefault();
    if (!onCreateThread || !threadForm.leadName.trim() || !threadForm.initialMessage.trim()) return;
    setCreatingThread(true);
    try {
      await onCreateThread({
        leadName: threadForm.leadName.trim(),
        address: threadForm.address.trim() || 'Property on file',
        city: threadForm.city.trim() || 'Primary Market',
        channel: threadForm.channel,
        jobValue: Number(threadForm.jobValue) || 24000,
        initialMessage: threadForm.initialMessage.trim(),
      });
      setThreadForm({
        leadName: '',
        address: '',
        city: 'Plano, TX',
        channel: 'SMS',
        jobValue: '24000',
        initialMessage: '',
      });
      setNewThreadOpen(false);
    } finally {
      setCreatingThread(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[620px]">
      {/* Thread List */}
      <aside className="lg:col-span-4 rounded-[26px] border border-[#E7EBF2] bg-[#F8FAFC]/90 p-4 flex flex-col shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold text-[#111318]">
            Conversations ({threads.length})
          </span>
          {onCreateThread && (
            <Button size="sm" variant="secondary" onClick={() => setNewThreadOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New Thread
            </Button>
          )}
        </div>

        <div className="flex items-center gap-1 rounded-2xl border border-[#E5E9F0] bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.03)] mb-4">
          {(['All', 'Voice AI', 'SMS', 'Email'] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannelFilter(ch)}
              className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                channelFilter === ch
                  ? 'bg-[#141518] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#111318]'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>

        <div className="space-y-1.5 overflow-y-auto roark-scroll flex-1">
          {visibleThreads.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <p className="text-xs font-medium text-[#64748B]">No conversations yet.</p>
              {onCreateThread && (
                <Button size="sm" variant="secondary" onClick={() => setNewThreadOpen(true)}>
                  Start First Thread
                </Button>
              )}
            </div>
          ) : (
            visibleThreads.map((t) => {
              const isSelected = activeThread?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelect(t)}
                  className={`w-full text-left rounded-[18px] p-3.5 transition-all cursor-pointer border ${
                    isSelected
                      ? 'bg-white border-[#D6DDE9] shadow-[0_4px_14px_-4px_rgba(15,23,42,0.08)]'
                      : 'bg-transparent border-transparent hover:bg-white/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {t.unread && (
                        <span className="h-2 w-2 rounded-full bg-[#3B82F6] shrink-0" />
                      )}
                      <span className="font-semibold text-sm text-[#111318] truncate">
                        {t.leadName}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#111318] tabular-nums shrink-0">
                      {formatCurrency(t.jobValue)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#64748B] truncate">
                    {t.channel} · {t.city} · {t.updatedAt}
                  </p>
                  <p className="mt-1.5 text-xs text-[#475569] line-clamp-2">{t.aiSummary}</p>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Conversation Pane */}
      <section className="lg:col-span-8 rounded-[26px] roark-card-rim flex flex-col overflow-hidden">
        {activeThread ? (
          <>
            <div className="px-6 py-4 border-b border-[#EEF1F6] bg-white/85 backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#111318]">
                  {activeThread.leadName}
                </h2>
                <p className="text-xs text-[#64748B]">
                  {activeThread.address}, {activeThread.city} · Stage: {activeThread.stage} · Score{' '}
                  <span className="font-mono font-semibold text-[#111318] tabular-nums">
                    {activeThread.roarkScore}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleInsertAiDraft}
                  disabled={draftingAi}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#111318] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition-all hover:bg-[#EFF4FF] hover:border-[#BFDBFE] cursor-pointer disabled:opacity-60"
                >
                  {draftingAi ? (
                    <Loader2 className="h-3.5 w-3.5 text-[#3B82F6] animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5 text-[#3B82F6]" />
                  )}
                  {draftingAi ? 'Drafting...' : 'Insert AI Draft'}
                </button>
                <span className="font-mono text-sm font-bold text-[#111318] tabular-nums">
                  {formatCurrency(activeThread.jobValue)}
                </span>
              </div>
            </div>

            {/* AI Intelligence Callout */}
            <div className="mx-6 mt-4 rounded-[18px] roark-pastel-blue px-4 py-3 flex items-start gap-2.5">
              <Sparkles className="h-4 w-4 text-[#2563EB] shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed text-[#1E3A8A]">
                <strong className="font-semibold">Roark AI Briefing:</strong>{' '}
                {activeThread.aiSummary}
              </p>
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[390px] roark-scroll">
              {activeThread.messages.map((m) => {
                const isOutbound = m.sender !== 'Homeowner';
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-2 mb-1 text-[11px] text-[#64748B]">
                      {m.channel === 'Voice AI' ? (
                        <Phone className="h-3 w-3" />
                      ) : m.channel === 'Email' ? (
                        <Mail className="h-3 w-3" />
                      ) : (
                        <MessageSquare className="h-3 w-3" />
                      )}
                      <span>{m.senderName}</span>
                      <span>·</span>
                      <span className="tabular-nums">{m.timestamp}</span>
                      {m.durationSec ? (
                        <span className="font-mono tabular-nums">({m.durationSec}s call)</span>
                      ) : null}
                    </div>
                    <div
                      className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        m.sender === 'Rep'
                          ? 'bg-[#141518] text-white'
                          : m.sender === 'AI Agent'
                            ? 'bg-[#F4F6FA] text-[#111318] border border-[#E6E8EE]'
                            : 'bg-[#E8F5EE] text-[#14532D]'
                      }`}
                    >
                      {m.body}
                    </div>
                  </div>
                );
              })}
            </div>

            {(aiError || aiRationale || suggestedSlot) && (
              <div className="px-4 py-2 border-t border-[#F1F3F7] bg-[#FAFBFD] space-y-1.5">
                {aiError && (
                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] flex items-center gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{aiError}</span>
                  </div>
                )}
                {(aiRationale || suggestedSlot) && !aiError && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    {aiRationale && (
                      <p className="text-[11px] text-[#475569]">
                        <strong className="font-semibold text-[#1E3A8A]">Draft Strategy:</strong>{' '}
                        {aiRationale}
                      </p>
                    )}
                    {suggestedSlot && onOpenBookings && (
                      <button
                        type="button"
                        onClick={onOpenBookings}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#EFF6FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer"
                      >
                        <CalendarCheck2 className="h-3 w-3" />
                        Book {suggestedSlot}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Reply Composer */}
            <form
              onSubmit={handleSend}
              className="p-4 border-t border-[#F1F3F7] bg-[#FAFBFD] flex flex-wrap sm:flex-nowrap items-center gap-2.5"
            >
              <select
                aria-label="Reply channel"
                value={replyChannel}
                onChange={(e) => setReplyChannel(e.target.value as 'SMS' | 'Email')}
                className="h-10 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#111318]"
              >
                <option value="SMS">SMS</option>
                <option value="Email">Email</option>
              </select>
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Reply to ${activeThread.leadName} via ${replyChannel}...`}
                className="flex-1 min-w-[200px] h-10 rounded-xl border border-[#E2E8F0] bg-white px-4 text-sm text-[#111318] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
              />
              <Button type="submit" disabled={sending || !draft.trim()}>
                <Send className="h-3.5 w-3.5" />
                Send
              </Button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <p className="text-sm font-medium text-[#475569]">
              No active homeowner conversations in this workspace yet.
            </p>
            {onCreateThread && (
              <Button size="sm" onClick={() => setNewThreadOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Start Conversation
              </Button>
            )}
          </div>
        )}
      </section>

      {/* New Conversation Modal */}
      <Dialog open={newThreadOpen} onOpenChange={setNewThreadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start Homeowner Conversation</DialogTitle>
            <DialogDescription>
              Open an SMS, Voice AI, or Email thread inside Unibox.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateThread} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Homeowner Name</span>
                <input
                  required
                  value={threadForm.leadName}
                  onChange={(e) => setThreadForm({ ...threadForm, leadName: e.target.value })}
                  placeholder="e.g., Jordan Vance"
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>City</span>
                <input
                  required
                  value={threadForm.city}
                  onChange={(e) => setThreadForm({ ...threadForm, city: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 block space-y-1 text-xs font-medium text-[#475569]">
                <span>Property Address</span>
                <input
                  value={threadForm.address}
                  onChange={(e) => setThreadForm({ ...threadForm, address: e.target.value })}
                  placeholder="1420 Oak Ridge Ln"
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Channel</span>
                <select
                  value={threadForm.channel}
                  onChange={(e) =>
                    setThreadForm({ ...threadForm, channel: e.target.value as MessageChannel })
                  }
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm text-[#111318]"
                >
                  <option value="SMS">SMS</option>
                  <option value="Email">Email</option>
                  <option value="Voice AI">Voice AI</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Initial Outreach Message</span>
              <textarea
                required
                rows={3}
                value={threadForm.initialMessage}
                onChange={(e) => setThreadForm({ ...threadForm, initialMessage: e.target.value })}
                placeholder="Hi Jordan, we have an inspector in your neighborhood tomorrow morning for a complimentary hail check..."
                className="w-full rounded-xl border border-[#E2E8F0] p-3 text-sm text-[#111318]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={() => setNewThreadOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingThread}>
                {creatingThread ? 'Starting...' : 'Send & Open Thread'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
