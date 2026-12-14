import type {
  DailyRevenuePoint,
  Lead,
  LeadSource,
  LedgerStatus,
  PipelineStage,
  RevenueLedgerRow,
  UniboxThread,
} from '../types/roark';

export interface OverviewChannelSplit {
  voicePct: number;
  smsPct: number;
  lsaPct: number;
}

export interface OverviewKpis {
  recoveredThisMonth: number;
  recoveredLastMonth: number;
  recoveryDeltaPct: number;
  avgSpeedToLeadSeconds: number;
  slaCompliancePct: number;
  speedBars: number[];
  speedDeltaVsTarget: number;
  totalLeadsHandled: number;
  totalBookedCount: number;
  channelMix: OverviewChannelSplit;
  leadVolumeDeltaPct: number;
  inspectionBookRatePct: number;
  bookRateDeltaPct: number;
  activePipelineValue: number;
  featuredPaidAmount: number;
  featuredRecoveredAmount: number;
  roiMultiple: number;
}

export interface LedgerFilterOptions {
  search: string;
  dateRange: 'this_month' | 'last_30' | 'last_90' | 'all';
  status: 'All' | LedgerStatus;
  source: 'All' | LeadSource;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function computeOverviewKpis(
  leads: Lead[],
  ledger: RevenueLedgerRow[],
  dailyMetrics: DailyRevenuePoint[],
  referenceMonthPrefix = '2026-12',
  threads: UniboxThread[] = [],
): OverviewKpis {
  const hasAnyData =
    leads.length > 0 || ledger.length > 0 || dailyMetrics.length > 0 || threads.length > 0;

  if (!hasAnyData) {
    return {
      recoveredThisMonth: 0,
      recoveredLastMonth: 0,
      recoveryDeltaPct: 0,
      avgSpeedToLeadSeconds: 0,
      slaCompliancePct: 0,
      speedBars: [],
      speedDeltaVsTarget: 0,
      totalLeadsHandled: 0,
      totalBookedCount: 0,
      channelMix: { voicePct: 0, smsPct: 0, lsaPct: 0 },
      leadVolumeDeltaPct: 0,
      inspectionBookRatePct: 0,
      bookRateDeltaPct: 0,
      activePipelineValue: 0,
      featuredPaidAmount: 0,
      featuredRecoveredAmount: 0,
      roiMultiple: 0,
    };
  }

  const currentMonthRows = ledger.filter((row) => row.bookedDate.startsWith(referenceMonthPrefix));
  const recoveredThisMonth = currentMonthRows.reduce((sum, row) => sum + row.jobValue, 0);

  const recoveredLastMonth = dailyMetrics.reduce((sum, pt) => sum + pt.lastMonth, 0);
  const recoveryDeltaPct =
    recoveredLastMonth > 0
      ? Number((((recoveredThisMonth - recoveredLastMonth) / recoveredLastMonth) * 100).toFixed(1))
      : recoveredThisMonth > 0
        ? 100
        : 0;

  const speedSamples = leads.filter((l) => l.speedToLeadSeconds > 0);
  const avgSpeedToLeadSeconds =
    speedSamples.length > 0
      ? Math.round(
          speedSamples.reduce((sum, l) => sum + l.speedToLeadSeconds, 0) / speedSamples.length,
        )
      : 0;

  const slaMeetingCount = speedSamples.filter((l) => l.speedToLeadSeconds <= 15).length;
  const slaCompliancePct =
    speedSamples.length > 0
      ? Number(((slaMeetingCount / speedSamples.length) * 100).toFixed(1))
      : 0;

  const speedBars = speedSamples
    .slice(0, 7)
    .map((l) => Math.max(4, Math.min(20, l.speedToLeadSeconds)))
    .reverse();

  const speedDeltaVsTarget = avgSpeedToLeadSeconds > 0 ? avgSpeedToLeadSeconds - 15 : 0;

  const baselineHandled = dailyMetrics.reduce((sum, pt) => sum + pt.leadsHandled, 0);
  const baselineBooked = dailyMetrics.reduce((sum, pt) => sum + pt.inspectionsBooked, 0);
  const bookedStageLeads = leads.filter((l) =>
    ['Booked', 'Inspection', 'Estimate Sent', 'Closed'].includes(l.stage),
  ).length;

  const totalLeadsHandled =
    baselineHandled > 0
      ? baselineHandled + Math.max(0, leads.length - 21)
      : leads.length;
  const totalBookedCount =
    baselineBooked > 0
      ? baselineBooked + Math.max(0, bookedStageLeads - 12)
      : bookedStageLeads;

  const inspectionBookRatePct =
    totalLeadsHandled > 0
      ? Number(Math.min(100, (totalBookedCount / totalLeadsHandled) * 100).toFixed(1))
      : 0;

  // Compute channel mix dynamically from leads & conversation threads
  let voiceCount = 0;
  let smsCount = 0;
  let lsaCount = 0;
  for (const lead of leads) {
    if (lead.source === 'Missed Call AI' || lead.source === 'Storm Reactivation') {
      voiceCount += 1;
    } else if (lead.source === 'Google LSA' || lead.source === 'Commercial TPO') {
      lsaCount += 1;
    } else {
      smsCount += 1;
    }
  }
  for (const th of threads) {
    if (th.channel === 'Voice AI') voiceCount += 1;
    else if (th.channel === 'SMS') smsCount += 1;
    else lsaCount += 1;
  }
  const channelTotal = voiceCount + smsCount + lsaCount;
  const channelMix: OverviewChannelSplit =
    channelTotal > 0
      ? (() => {
          const voicePct = Math.round((voiceCount / channelTotal) * 100);
          const smsPct = Math.round((smsCount / channelTotal) * 100);
          const lsaPct = Math.max(0, 100 - voicePct - smsPct);
          return { voicePct, smsPct, lsaPct };
        })()
      : { voicePct: 0, smsPct: 0, lsaPct: 0 };

  const half = Math.floor(dailyMetrics.length / 2);
  const earlyDailyLeads = dailyMetrics
    .slice(0, half)
    .reduce((sum, pt) => sum + pt.leadsHandled, 0);
  const recentDailyLeads = dailyMetrics
    .slice(half)
    .reduce((sum, pt) => sum + pt.leadsHandled, 0);
  const leadVolumeDeltaPct =
    earlyDailyLeads > 0
      ? Number((((recentDailyLeads - earlyDailyLeads) / earlyDailyLeads) * 100).toFixed(1))
      : leads.length > 0
        ? 100
        : 0;

  const earlyBooked = dailyMetrics
    .slice(0, half)
    .reduce((sum, pt) => sum + pt.inspectionsBooked, 0);
  const earlyRate = earlyDailyLeads > 0 ? (earlyBooked / earlyDailyLeads) * 100 : 0;
  const bookRateDeltaPct =
    earlyRate > 0 ? Number((inspectionBookRatePct - earlyRate).toFixed(1)) : 0;

  const activePipelineValue = leads
    .filter((l) => l.stage !== 'Closed')
    .reduce((sum, l) => sum + l.jobValue, 0);

  const featuredRow = ledger.find((r) => r.isFeaturedRoi) ?? currentMonthRows[0] ?? ledger[0];
  const featuredPaidAmount = featuredRow?.roarkFee ?? 0;
  const featuredRecoveredAmount = featuredRow?.jobValue ?? 0;
  const roiMultiple =
    featuredPaidAmount > 0 ? Number((featuredRecoveredAmount / featuredPaidAmount).toFixed(1)) : 0;

  return {
    recoveredThisMonth,
    recoveredLastMonth,
    recoveryDeltaPct,
    avgSpeedToLeadSeconds,
    slaCompliancePct,
    speedBars,
    speedDeltaVsTarget,
    totalLeadsHandled,
    totalBookedCount,
    channelMix,
    leadVolumeDeltaPct,
    inspectionBookRatePct,
    bookRateDeltaPct,
    activePipelineValue,
    featuredPaidAmount,
    featuredRecoveredAmount,
    roiMultiple,
  };
}

export function groupLeadsByStage(
  leads: Lead[],
  stages: PipelineStage[],
): Record<PipelineStage, { items: Lead[]; totalValue: number }> {
  const grouped = {} as Record<PipelineStage, { items: Lead[]; totalValue: number }>;
  for (const stage of stages) {
    grouped[stage] = { items: [], totalValue: 0 };
  }
  for (const lead of leads) {
    if (!grouped[lead.stage]) {
      grouped[lead.stage] = { items: [], totalValue: 0 };
    }
    grouped[lead.stage].items.push(lead);
    grouped[lead.stage].totalValue += lead.jobValue;
  }
  return grouped;
}

export function filterLedgerRows(
  rows: RevenueLedgerRow[],
  filters: LedgerFilterOptions,
  todayIso = '2026-12-12',
): RevenueLedgerRow[] {
  const searchLower = filters.search.trim().toLowerCase();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();

  return rows.filter((row) => {
    if (filters.status !== 'All' && row.status !== filters.status) return false;
    if (filters.source !== 'All' && row.leadSource !== filters.source) return false;

    if (filters.dateRange === 'this_month') {
      if (!row.bookedDate.startsWith(todayIso.slice(0, 7))) return false;
    } else if (filters.dateRange === 'last_30' || filters.dateRange === 'last_90') {
      const rowMs = new Date(`${row.bookedDate}T00:00:00Z`).getTime();
      const maxDays = filters.dateRange === 'last_30' ? 30 : 90;
      const diffDays = (todayMs - rowMs) / (1000 * 60 * 60 * 24);
      if (diffDays > maxDays || diffDays < -1) return false;
    }

    if (searchLower) {
      const hay = `${row.leadName} ${row.city} ${row.originalStatus} ${row.roofNotes} ${row.leadSource}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }

    return true;
  });
}

export function computeLedgerSummary(rows: RevenueLedgerRow[]): {
  totalJobValue: number;
  totalRoarkFees: number;
  netRoiMultiple: number;
} {
  const totalJobValue = rows.reduce((sum, r) => sum + r.jobValue, 0);
  const totalRoarkFees = rows.reduce((sum, r) => sum + r.roarkFee, 0);
  const netRoiMultiple =
    totalRoarkFees > 0 ? Number((totalJobValue / totalRoarkFees).toFixed(1)) : 0;
  return { totalJobValue, totalRoarkFees, netRoiMultiple };
}
