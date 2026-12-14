import React from 'react';
import {
  ArrowUpRight,
  CalendarCheck2,
  CheckCircle2,
  Database,
  FileCheck2,
  PhoneCall,
  Plus,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  ActivityEvent,
  DailyRevenuePoint,
  Lead,
  RevenueLedgerRow,
  UniboxThread,
} from '../types/roark';
import { computeOverviewKpis, formatCurrency } from '../utils/metrics';
import { HeroSparklineChart, RevenueComparisonAreaChart } from '../components/charts/RoarkCharts';
import { Button } from '../components/ui/primitives';
import type { NavPage } from '../components/layout/AppShell';

interface OverviewPageProps {
  leads: Lead[];
  ledger: RevenueLedgerRow[];
  dailyMetrics: DailyRevenuePoint[];
  activities: ActivityEvent[];
  threads?: UniboxThread[];
  onNavigate: (page: NavPage) => void;
  onTriggerAiFollowup: () => Promise<void>;
  isTriggeringAi: boolean;
  onSeedDemoWorkspace?: () => Promise<void>;
  isSeedingDemo?: boolean;
}

function getActivityIcon(category: ActivityEvent['category']) {
  switch (category) {
    case 'booked':
      return CalendarCheck2;
    case 'closed':
      return CheckCircle2;
    case 'estimate':
      return FileCheck2;
    default:
      return PhoneCall;
  }
}

export function OverviewPage({
  leads,
  ledger,
  dailyMetrics,
  activities,
  threads = [],
  onNavigate,
  onTriggerAiFollowup,
  isTriggeringAi,
  onSeedDemoWorkspace,
  isSeedingDemo = false,
}: OverviewPageProps) {
  const referenceMonth =
    ledger[0]?.bookedDate.slice(0, 7) || new Date().toISOString().slice(0, 7);
  const kpis = computeOverviewKpis(leads, ledger, dailyMetrics, referenceMonth, threads);
  const netDelta = kpis.recoveredThisMonth - kpis.recoveredLastMonth;
  const isEmptyWorkspace = leads.length === 0 && ledger.length === 0;

  return (
    <div className="space-y-7">
      {isEmptyWorkspace && (
        <section
          aria-label="Workspace onboarding"
          className="rounded-[24px] border border-[#DBEAFE] bg-gradient-to-r from-[#EFF6FF] via-[#F8FAFC] to-[#F5F3FF] px-6 py-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-1 max-w-2xl">
            <h2 className="font-display text-[17px] font-bold text-[#111318]">
              Your Roark revenue workspace is ready
            </h2>
            <p className="text-xs leading-relaxed text-[#475569]">
              Add your first homeowner lead, connect a CRM integration in Settings, or load sample storm-recovery records to explore live pipeline, dispatch, and ROI analytics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button variant="secondary" onClick={() => onNavigate('Pipeline')}>
              <Plus className="h-4 w-4" />
              Add First Lead
            </Button>
            {onSeedDemoWorkspace && (
              <Button onClick={onSeedDemoWorkspace} disabled={isSeedingDemo}>
                <Database className="h-4 w-4" />
                {isSeedingDemo ? 'Loading Sample Data...' : 'Load Sample Storm Data'}
              </Button>
            )}
          </div>
        </section>
      )}

      {/* Top Row: Hero Recovery Card + 3 Pastel Operations Pulse Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Hero Metric Card (Soft Ice Blue) */}
        <section className="xl:col-span-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-[17px] font-semibold tracking-tight text-[#111318]">
              Recovered Revenue
            </h2>
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${
                kpis.recoveryDeltaPct >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
              }`}
            >
              {kpis.recoveryDeltaPct > 0 ? `+${kpis.recoveryDeltaPct}%` : `${kpis.recoveryDeltaPct}%`} vs last mo
            </span>
          </div>

          <div className="flex-1 rounded-[26px] roark-pastel-blue p-6 flex flex-col justify-between min-h-[278px]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-[38px] sm:text-[44px] font-extrabold tracking-[-0.035em] text-[#111318] leading-none tabular-nums">
                  {formatCurrency(kpis.recoveredThisMonth)}
                </p>
                <p className="mt-2 text-sm font-medium text-[#475569]">
                  Recovered this Month ·{' '}
                  <span className="font-mono text-[#16A34A] font-semibold tabular-nums">
                    {netDelta >= 0 ? `+${formatCurrency(netDelta)}` : formatCurrency(netDelta)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('Revenue')}
                aria-label="Open Revenue Recovery Ledger"
                className="flex h-9 w-9 items-center justify-center rounded-full roark-glass text-[#111318] transition-all hover:bg-white hover:scale-105 cursor-pointer"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex-1">
              <HeroSparklineChart
                dailyMetrics={dailyMetrics}
                totalRecovered={kpis.recoveredThisMonth}
              />
            </div>
          </div>
        </section>

        {/* Right: Top Row Operations KPI Cards with Embedded Micro-Visualizations */}
        <section className="xl:col-span-7 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-[17px] font-semibold tracking-tight text-[#111318]">
              Operations Pulse
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('Pipeline')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#111318] transition-colors cursor-pointer"
            >
              <span>Active Pipeline</span>
              <span className="font-mono font-semibold tabular-nums text-[#111318]">
                {formatCurrency(kpis.activePipelineValue)}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
            {/* Card 1: Speed-to-Lead + Latency Histogram */}
            <div className="rounded-[26px] roark-pastel-lilac p-5 flex flex-col justify-between min-h-[250px] transition-transform duration-150 hover:-translate-y-0.5">
              <div>
                <p className="text-xs font-medium text-[#5B5470]">Speed-to-Lead</p>
                <p className="mt-2 font-display text-[28px] font-bold tracking-[-0.03em] text-[#111318] tabular-nums leading-tight">
                  {kpis.avgSpeedToLeadSeconds > 0 ? `${kpis.avgSpeedToLeadSeconds} seconds` : '—'}
                </p>
                <p className="mt-1 text-xs text-[#645E78]">vs 42m industry avg</p>
              </div>

              {/* Latency Micro-Histogram */}
              <div className="my-4 space-y-1.5">
                <div className="flex items-end gap-1.5 h-10" aria-hidden="true">
                  {(kpis.speedBars.length > 0 ? kpis.speedBars : [0, 0, 0, 0, 0, 0, 0]).map((sec, idx, arr) => (
                    <div key={idx} className="flex-1 flex flex-col items-center gap-1">
                      <div
                        style={{ height: sec > 0 ? `${Math.max(4, Math.round((sec / 20) * 34))}px` : '4px' }}
                        className={`w-full rounded-md ${
                          sec === 0
                            ? 'bg-[#6D28D9]/12'
                            : idx === arr.length - 1
                              ? 'bg-[#6D28D9]'
                              : 'bg-[#6D28D9]/25'
                        }`}
                      />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-[#645E78] tabular-nums">
                  <span>{kpis.slaCompliancePct}% SLA</span>
                  <span>&lt;15s target</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl roark-glass text-[#141518]">
                  <Zap className="h-4.5 w-4.5" />
                </div>
                <span className="font-mono text-xs font-semibold text-[#16A34A] tabular-nums">
                  {kpis.avgSpeedToLeadSeconds > 0
                    ? kpis.speedDeltaVsTarget <= 0
                      ? `${kpis.speedDeltaVsTarget}s vs SLA`
                      : `+${kpis.speedDeltaVsTarget}s vs SLA`
                    : 'No calls yet'}
                </span>
              </div>
            </div>

            {/* Card 2: Total Leads Handled + Channel Split Bar */}
            <div className="rounded-[26px] roark-pastel-sage p-5 flex flex-col justify-between min-h-[250px] transition-transform duration-150 hover:-translate-y-0.5">
              <div>
                <p className="text-xs font-medium text-[#3F6350]">Total Leads Handled</p>
                <p className="mt-2 font-display text-[28px] font-bold tracking-[-0.03em] text-[#111318] tabular-nums leading-tight">
                  {kpis.totalLeadsHandled.toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-[#4C735E]">Voice + SMS reactivation</p>
              </div>

              {/* Channel Mix Stacked Bar */}
              <div className="my-4 space-y-2">
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/75 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
                  <div className="h-full bg-[#15803D]" style={{ width: `${kpis.channelMix.voicePct}%` }} />
                  <div className="h-full bg-[#4ADE80]" style={{ width: `${kpis.channelMix.smsPct}%` }} />
                  <div className="h-full bg-[#BBF7D0]" style={{ width: `${kpis.channelMix.lsaPct}%` }} />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-[#3F6350] tabular-nums">
                  <span>{kpis.channelMix.voicePct}% Voice</span>
                  <span>{kpis.channelMix.smsPct}% SMS</span>
                  <span>{kpis.channelMix.lsaPct}% LSA</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl roark-glass text-[#141518]">
                  <PhoneCall className="h-4.5 w-4.5" />
                </div>
                <span className="font-mono text-xs font-semibold text-[#16A34A] tabular-nums">
                  {kpis.leadVolumeDeltaPct > 0 ? `+${kpis.leadVolumeDeltaPct}%` : `${kpis.leadVolumeDeltaPct}%`}
                </span>
              </div>
            </div>

            {/* Card 3: Inspection Book Rate + Conversion Meter */}
            <div className="rounded-[26px] roark-pastel-ivory p-5 flex flex-col justify-between min-h-[250px] transition-transform duration-150 hover:-translate-y-0.5">
              <div>
                <p className="text-xs font-medium text-[#716443]">Inspection Book Rate</p>
                <p className="mt-2 font-display text-[28px] font-bold tracking-[-0.03em] text-[#111318] tabular-nums leading-tight">
                  {kpis.inspectionBookRatePct}%
                </p>
                <p className="mt-1 text-xs text-[#7D6E48]">Qualified roof appointments</p>
              </div>

              {/* Conversion Meter */}
              <div className="my-4 space-y-2">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/80 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)]">
                  <div
                    className="h-full rounded-full bg-[#D97706] transition-all duration-300"
                    style={{ width: `${Math.min(100, kpis.inspectionBookRatePct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-[#716443] tabular-nums">
                  <span>{kpis.totalBookedCount} booked</span>
                  <span>{kpis.totalLeadsHandled} total</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl roark-glass text-[#141518]">
                  <CalendarCheck2 className="h-4.5 w-4.5" />
                </div>
                <span className="font-mono text-xs font-semibold text-[#D97706] tabular-nums">
                  {kpis.bookRateDeltaPct >= 0 ? `+${kpis.bookRateDeltaPct}%` : `${kpis.bookRateDeltaPct}%`}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Row: Revenue Recovered vs Last Month Chart + Live AI Activity Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Bottom Left: Clean Minimal Area Chart */}
        <section className="xl:col-span-7 rounded-[26px] roark-card-rim p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-[17px] font-semibold tracking-tight text-[#111318]">
                Revenue Recovered vs. Last Month
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                {formatCurrency(kpis.recoveredThisMonth)} this month vs{' '}
                {formatCurrency(kpis.recoveredLastMonth)} prior period
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('Revenue')}>
              View Ledger
            </Button>
          </div>

          <RevenueComparisonAreaChart dailyMetrics={dailyMetrics} />
        </section>

        {/* Bottom Right: Hairline-Separated Obsidian Live AI Activity Feed */}
        <section className="xl:col-span-5 relative overflow-hidden rounded-[26px] roark-obsidian-rim p-6 text-white flex flex-col justify-between min-h-[320px]">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-10 -right-10 h-52 w-52 text-white/[0.045]"
            viewBox="0 0 200 200"
            fill="none"
          >
            <rect x="30" y="30" width="130" height="130" rx="22" stroke="currentColor" strokeWidth="1.5" transform="rotate(-12 95 95)" />
            <rect x="52" y="52" width="130" height="130" rx="22" stroke="currentColor" strokeWidth="1.5" transform="rotate(-12 117 117)" />
          </svg>

          <div>
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4ADE80] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#22C55E]" />
                </span>
                <h2 className="font-display text-[16px] font-semibold tracking-[0.005em] text-white">
                  Live AI Activity Feed
                </h2>
              </div>
              <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                {activities.length} live events
              </span>
            </div>

            <div className="relative">
              <div className="divide-y divide-white/[0.07] max-h-[214px] overflow-y-auto pr-1 pb-5 roark-scroll">
              {activities.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#94A3B8]">
                  No dispatch activity recorded yet. Trigger AI follow-up or add leads to begin logging events.
                </div>
              ) : (
                activities.slice(0, 6).map((act, idx) => {
                  const Icon = getActivityIcon(act.category);
                  return (
                    <div
                      key={act.id}
                      className="flex items-start justify-between gap-3 py-3 first:pt-3.5 transition-colors hover:bg-white/[0.03] rounded-lg px-1.5 -mx-1.5"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
                            idx === 0
                              ? 'bg-[#22C55E]/15 text-[#4ADE80]'
                              : 'bg-white/[0.07] text-[#94A3B8]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] leading-snug text-[#F8FAFC] font-medium">
                            {act.message}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#94A3B8] tabular-nums">
                            {act.city} · {act.timestampLabel}
                          </p>
                        </div>
                      </div>
                      {act.valueDelta ? (
                        <span className="shrink-0 font-mono text-xs font-semibold text-[#4ADE80] tabular-nums">
                          +{formatCurrency(act.valueDelta)}
                        </span>
                      ) : null}
                    </div>
                  );
                })
              )}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#121418] to-transparent"
              />
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-3 relative z-10">
            <button
              type="button"
              disabled={isTriggeringAi}
              onClick={onTriggerAiFollowup}
              className="inline-flex items-center gap-2 rounded-full bg-[#C7DCF9] px-4 py-2 text-xs font-semibold text-[#111318] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_6px_18px_-4px_rgba(199,220,249,0.35)] transition-all hover:bg-white cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {isTriggeringAi ? 'Running AI Dialer...' : 'Trigger AI Follow-Up'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('Unibox')}
              className="text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer"
            >
              Open Unibox →
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
