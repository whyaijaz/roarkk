import type {
  DailyRevenuePoint,
  Lead,
  LeadSource,
  LedgerStatus,
  PipelineStage,
  RevenueLedgerRow,
} from '../types/roark';

export interface OverviewKpis {
  recoveredThisMonth: number;
  recoveredLastMonth: number;
  recoveryDeltaPct: number;
  avgSpeedToLeadSeconds: number;
  totalLeadsHandled: number;
  inspectionBookRatePct: number;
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
): OverviewKpis {
  const currentMonthRows = ledger.filter((row) => row.bookedDate.startsWith(referenceMonthPrefix));
  const recoveredThisMonth = currentMonthRows.reduce((sum, row) => sum + row.jobValue, 0);

  const recoveredLastMonth = dailyMetrics.reduce((sum, pt) => sum + pt.lastMonth, 0);
  const recoveryDeltaPct =
    recoveredLastMonth > 0
      ? Number((((recoveredThisMonth - recoveredLastMonth) / recoveredLastMonth) * 100).toFixed(1))
      : 0;

  const speedSamples = leads.filter((l) => l.speedToLeadSeconds > 0);
  const avgSpeedToLeadSeconds =
    speedSamples.length > 0
      ? Math.round(
          speedSamples.reduce((sum, l) => sum + l.speedToLeadSeconds, 0) / speedSamples.length,
        )
      : 12;

  const baselineHandled = dailyMetrics.reduce((sum, pt) => sum + pt.leadsHandled, 0);
  const baselineBooked = dailyMetrics.reduce((sum, pt) => sum + pt.inspectionsBooked, 0);
  const extraLiveBooked = leads.filter((l) =>
    ['Booked', 'Inspection', 'Estimate Sent', 'Closed'].includes(l.stage),
  ).length;

  const totalLeadsHandled = baselineHandled + Math.max(0, leads.length - 21);
  const totalBooked = baselineBooked + Math.max(0, extraLiveBooked - 12);
  const inspectionBookRatePct =
    totalLeadsHandled > 0
      ? Number(Math.min(100, (totalBooked / totalLeadsHandled) * 100).toFixed(1))
      : 0;

  const activePipelineValue = leads
    .filter((l) => l.stage !== 'Closed')
    .reduce((sum, l) => sum + l.jobValue, 0);

  const featuredRow = ledger.find((r) => r.isFeaturedRoi) ?? currentMonthRows[0];
  const featuredPaidAmount = featuredRow?.roarkFee ?? 797;
  const featuredRecoveredAmount = featuredRow?.jobValue ?? 47000;
  const roiMultiple =
    featuredPaidAmount > 0 ? Number((featuredRecoveredAmount / featuredPaidAmount).toFixed(1)) : 0;

  return {
    recoveredThisMonth,
    recoveredLastMonth,
    recoveryDeltaPct,
    avgSpeedToLeadSeconds,
    totalLeadsHandled,
    inspectionBookRatePct,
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
