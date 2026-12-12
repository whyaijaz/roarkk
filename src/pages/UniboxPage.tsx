import React, { useMemo, useState } from 'react';
import { Mail, MessageSquare, Phone, Send, Sparkles, Wand2 } from 'lucide-react';
import type { MessageChannel, UniboxThread } from '../types/roark';
import { formatCurrency } from '../utils/metrics';
import { Button } from '../components/ui/primitives';

interface UniboxPageProps {
  threads: UniboxThread[];
  onSendMessage: (threadId: string, body: string, channel: MessageChannel) => Promise<void>;
  onMarkThreadRead: (threadId: string) => Promise<void>;
}

function buildAiSuggestedReply(thread: UniboxThread): string {
  const firstName = thread.leadName.split(' ')[0];
  if (thread.stage === 'Interested') {
    return `Hi ${firstName}, yes—we include high-resolution chalk-marked slope photos, EagleView measurements, and Xactimate line-items formatted directly for your adjuster. Would Monday at 10:30 AM work for Derek to stop by?`;
  }
  if (thread.stage === 'Estimate Sent') {
    return `Hi ${firstName}, checking in on the ${formatCurrency(thread.jobValue)} proposal we sent over. Happy to walk through the Class 4 shingle warranty or deductible breakdown on a quick 5-minute call today.`;
  }
  return `Hi ${firstName}, your inspection team is confirmed and we've attached your property's aerial report to the file. Reply here anytime if gate codes or timing change.`;
}

export function UniboxPage({
  threads,
  onSendMessage,
  onMarkThreadRead,
}: UniboxPageProps) {
  const [selectedId, setSelectedId] = useState<string>(threads[0]?.id ?? '');
  const [channelFilter, setChannelFilter] = useState<'All' | MessageChannel>('All');
  const [replyChannel, setReplyChannel] = useState<MessageChannel>('SMS');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const visibleThreads = useMemo(() => {
    return threads.filter((t) => channelFilter === 'All' || t.channel === channelFilter);
  }, [threads, channelFilter]);

  const activeThread =
    threads.find((t) => t.id === selectedId) ?? visibleThreads[0] ?? threads[0];

  async function handleSelect(thread: UniboxThread) {
    setSelectedId(thread.id);
    if (thread.unread) {
      await onMarkThreadRead(thread.id);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || !draft.trim() || sending) return;
    setSending(true);
    try {
      await onSendMessage(activeThread.id, draft.trim(), replyChannel);
      setDraft('');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[620px]">
      {/* Thread List */}
      <aside className="lg:col-span-4 rounded-[26px] border border-[#E7EBF2] bg-[#F8FAFC]/90 p-4 flex flex-col shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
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
          {visibleThreads.map((t) => {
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
          })}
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
                  onClick={() => setDraft(buildAiSuggestedReply(activeThread))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#111318] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition-all hover:bg-[#EFF4FF] hover:border-[#BFDBFE] cursor-pointer"
                >
                  <Wand2 className="h-3.5 w-3.5 text-[#3B82F6]" />
                  Insert AI Draft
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

            {/* Reply Composer */}
            <form
              onSubmit={handleSend}
              className="p-4 border-t border-[#F1F3F7] bg-[#FAFBFD] flex flex-wrap sm:flex-nowrap items-center gap-2.5"
            >
              <select
                aria-label="Reply channel"
                value={replyChannel}
                onChange={(e) => setReplyChannel(e.target.value as MessageChannel)}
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
          <div className="flex-1 flex items-center justify-center text-sm text-[#64748B]">
            Select a conversation to view transcripts and reply.
          </div>
        )}
      </section>
    </div>
  );
}
