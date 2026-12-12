import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ArrowUpRight,
  CalendarCheck2,
  CheckCircle2,
  Download,
  PhoneCall,
  Search,
  TrendingUp,
} from 'lucide-react';
import type { LeadSource, LedgerStatus, RevenueLedgerRow } from '../types/roark';
import {
  computeLedgerSummary,
  filterLedgerRows,
  formatCurrency,
  type LedgerFilterOptions,
} from '../utils/metrics';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/primitives';

interface RevenuePageProps {
  ledger: RevenueLedgerRow[];
}

const STATUS_PILL_STYLES: Record<LedgerStatus, string> = {
  'Closed Won': 'bg-[#E8F5EE] text-[#15803D] border-[#BBF7D0]',
  'Estimate Sent': 'bg-[#EFEBF9] text-[#6D28D9] border-[#DDD6FE]',
  'Inspection Booked': 'bg-[#EBF3FC] text-[#1D4ED8] border-[#BFDBFE]',
  'Supplement Pending': 'bg-[#FAF4E1] text-[#B45309] border-[#FDE68A]',
};

type SortKey = 'bookedDate' | 'jobValue' | 'roarkFee';

export function RevenuePage({ ledger }: RevenuePageProps) {
  const [filters, setFilters] = useState<LedgerFilterOptions>({
    search: '',
    dateRange: 'this_month',
    status: 'All',
    source: 'All',
  });
  const [sortKey, setSortKey] = useState<SortKey>('bookedDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [auditRow, setAuditRow] = useState<RevenueLedgerRow | null>(null);

  const featuredCase = useMemo(
    () => ledger.find((r) => r.isFeaturedRoi) ?? ledger[0],
    [ledger],
  );

  const filteredRows = useMemo(() => {
    const base = filterLedgerRows(ledger, filters);
    return [...base].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'jobValue') return (a.jobValue - b.jobValue) * mul;
      if (sortKey === 'roarkFee') return (a.roarkFee - b.roarkFee) * mul;
      return a.bookedDate.localeCompare(b.bookedDate) * mul;
    });
  }, [ledger, filters, sortKey, sortDir]);

  const summary = useMemo(() => computeLedgerSummary(filteredRows), [filteredRows]);

  const paidAmount = featuredCase?.roarkFee ?? 797;
  const recoveredCaseAmount = featuredCase?.jobValue ?? 47000;
  const caseMultiple = (recoveredCaseAmount / Math.max(1, paidAmount)).toFixed(1);
  const feeRatioPct =
    summary.totalJobValue > 0
      ? ((summary.totalRoarkFees / summary.totalJobValue) * 100).toFixed(2)
      : '0.00';

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  }

  function exportCsv() {
    const headers = [
      'Lead Name',
      'City',
      'Original Status',
      'AI Call Date',
      'Booked Date',
      'Job Value',
      'Roark Fee',
      'Status',
      'Lead Source',
    ];
    const lines = filteredRows.map((r) =>
      [
        `"${r.leadName}"`,
        `"${r.city}"`,
        `"${r.originalStatus}"`,
        r.aiCallDate,
        r.bookedDate,
        r.jobValue,
        r.roarkFee,
        `"${r.status}"`,
        `"${r.leadSource}"`,
      ].join(','),
    );
    const csv = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roark-revenue-ledger-${filters.dateRange}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Top Fintech ROI Calculator Widget */}
      <section className="rounded-[28px] roark-obsidian-rim text-white p-6 sm:p-8 relative overflow-hidden">
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-3">
            <p className="text-xs font-medium text-[#94A3B8] tracking-[0.02em]">
              Verified Attribution · Revenue Recovery Ledger
            </p>
            <h2 className="font-display text-2xl sm:text-[32px] font-bold tracking-[-0.03em] leading-tight text-balance">
              You paid Roark{' '}
              <span className="text-[#C7DCF9] font-mono tabular-nums">
                {formatCurrency(paidAmount)}
              </span>
              . We recovered{' '}
              <span className="text-[#4ADE80] font-mono tabular-nums">
                {formatCurrency(recoveredCaseAmount)}
              </span>
              .
            </h2>
            <p className="text-sm text-[#A1A7B3] max-w-2xl">
              Featured reactivation: {featuredCase?.leadName} ({featuredCase?.originalStatus} in
              CRM). Single-claim return of{' '}
              <span className="font-mono font-semibold text-white tabular-nums">
                {caseMultiple}x
              </span>{' '}
              · Effective fee ratio across filtered ledger:{' '}
              <span className="font-mono font-semibold text-[#C7DCF9] tabular-nums">
                {feeRatioPct}%
              </span>
              .
            </p>
          </div>

          {/* Right: Live Filtered Ledger Totals */}
          <div className="lg:col-span-5 grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white/[0.06] backdrop-blur-md border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-4">
              <p className="text-[11px] text-[#94A3B8]">Filtered Recovered</p>
              <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold text-white tabular-nums">
                {formatCurrency(summary.totalJobValue)}
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.06] backdrop-blur-md border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-4">
              <p className="text-[11px] text-[#94A3B8]">Roark Fees</p>
              <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold text-[#C7DCF9] tabular-nums">
                {formatCurrency(summary.totalRoarkFees)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#22C55E]/[0.12] backdrop-blur-md border border-[#4ADE80]/25 shadow-[inset_0_1px_0_rgba(74,222,128,0.14)] p-4">
              <p className="text-[11px] text-[#86EFAC] flex items-center gap-1">
                <TrendingUp className="h-3 w-3" /> Net ROI
              </p>
              <p className="mt-1.5 font-mono text-lg sm:text-xl font-bold text-[#4ADE80] tabular-nums">
                {summary.netRoiMultiple}x
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Robust Filter Bar */}
      <section className="rounded-[22px] roark-card-rim p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              placeholder="Search homeowner or roof notes..."
              className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#F8FAFC] pl-10 pr-3 text-sm text-[#111318] placeholder:text-[#94A3B8] shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
            />
          </div>

          <Select
            value={filters.dateRange}
            onValueChange={(v) =>
              setFilters({ ...filters, dateRange: v as LedgerFilterOptions['dateRange'] })
            }
          >
            <SelectTrigger aria-label="Filter by date range" className="w-40">
              <SelectValue placeholder="Date Range" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="this_month">This Month</SelectItem>
              <SelectItem value="last_30">Last 30 Days</SelectItem>
              <SelectItem value="last_90">Last 90 Days</SelectItem>
              <SelectItem value="all">All Time</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={filters.status}
            onValueChange={(v) =>
              setFilters({ ...filters, status: v as LedgerFilterOptions['status'] })
            }
          >
            <SelectTrigger aria-label="Filter by job status" className="w-44">
              <SelectValue placeholder="Job Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Statuses</SelectItem>
              <SelectItem value="Closed Won">Closed Won</SelectItem>
              <SelectItem value="Estimate Sent">Estimate Sent</SelectItem>
              <SelectItem value="Inspection Booked">Inspection Booked</SelectItem>
              <SelectItem value="Supplement Pending">Supplement Pending</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={filters.source}
            onValueChange={(v) =>
              setFilters({ ...filters, source: v as LedgerFilterOptions['source'] })
            }
          >
            <SelectTrigger aria-label="Filter by lead source" className="w-48">
              <SelectValue placeholder="Lead Source" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Sources</SelectItem>
              {(
                [
                  'Storm Reactivation',
                  'Commercial TPO',
                  'Insurance Claim',
                  'Hail Outbound',
                  'Aged CRM',
                  'Missed Call AI',
                  'Google LSA',
                ] as LeadSource[]
              ).map((src) => (
                <SelectItem key={src} value={src}>
                  {src}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button variant="secondary" onClick={exportCsv}>
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </section>

      {/* Fintech Ledger Table */}
      <section className="overflow-hidden rounded-[24px] roark-card-rim">
        <div className="overflow-x-auto roark-scroll">
          <table className="w-full min-w-[920px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EEF1F6] bg-[#FAFBFD]/85 text-[11px] font-semibold tracking-[0.015em] text-[#64748B]">
                <th className="py-3.5 pl-6 pr-4">Lead Name</th>
                <th className="py-3.5 px-4">Original Status</th>
                <th className="py-3.5 px-4 whitespace-nowrap">AI Call Date</th>
                <th className="py-3.5 px-4 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('bookedDate')}
                    className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                  >
                    Booked Date <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('jobValue')}
                    className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                  >
                    Job Value <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3.5 pl-4 pr-6 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('roarkFee')}
                    className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                  >
                    Roark Fee <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F3F7] text-sm">
              {filteredRows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setAuditRow(row)}
                  className="transition-colors hover:bg-[#F8FAFD] cursor-pointer"
                >
                  <td className="py-4 pl-6 pr-4">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#111318]">{row.leadName}</span>
                      {row.isFeaturedRoi && (
                        <ArrowUpRight className="h-3.5 w-3.5 text-[#16A34A]" />
                      )}
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {row.city} · {row.leadSource} · {row.roofNotes}
                    </p>
                  </td>
                  <td className="py-4 px-4 whitespace-nowrap">
                    <span className="inline-flex items-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#475569]">
                      {row.originalStatus}
                    </span>
                  </td>
                  <td className="py-4 px-4 font-mono text-xs text-[#475569] tabular-nums whitespace-nowrap">
                    {row.aiCallDate}
                  </td>
                  <td className="py-4 px-4 font-mono text-xs text-[#475569] tabular-nums whitespace-nowrap">
                    {row.bookedDate}
                  </td>
                  <td className="py-4 px-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                        STATUS_PILL_STYLES[row.status]
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="py-4 px-4 text-right font-mono font-bold text-[#111318] tabular-nums whitespace-nowrap">
                    {formatCurrency(row.jobValue)}
                  </td>
                  <td className="py-4 pl-4 pr-6 text-right font-mono text-xs font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                    {formatCurrency(row.roarkFee)}
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-[#64748B]">
                    No recovered jobs match your active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Verified Attribution Audit Modal */}
      <Dialog open={!!auditRow} onOpenChange={(o) => !o && setAuditRow(null)}>
        <DialogContent className="max-w-lg">
          {auditRow && (
            <>
              <DialogHeader>
                <DialogTitle>Attribution Audit · {auditRow.leadName}</DialogTitle>
                <DialogDescription>
                  {auditRow.city} · {auditRow.leadSource}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#141518] p-4 text-white">
                  <div>
                    <p className="text-[11px] text-[#94A3B8]">Job Value</p>
                    <p className="font-mono text-base font-bold text-[#4ADE80] tabular-nums mt-0.5">
                      {formatCurrency(auditRow.jobValue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#94A3B8]">Roark Fee</p>
                    <p className="font-mono text-base font-bold text-[#C7DCF9] tabular-nums mt-0.5">
                      {formatCurrency(auditRow.roarkFee)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#94A3B8]">Return Multiple</p>
                    <p className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                      {(auditRow.jobValue / Math.max(1, auditRow.roarkFee)).toFixed(1)}x
                    </p>
                  </div>
                </div>

                <div className="space-y-3 rounded-2xl border border-[#EAECEF] p-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 h-6 w-6 rounded-full bg-[#FAF4E1] text-[#B45309] flex items-center justify-center text-xs font-bold">
                      1
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#111318]">
                        Original Dormant State: {auditRow.originalStatus}
                      </p>
                      <p className="text-xs text-[#64748B]">{auditRow.roofNotes}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 h-6 w-6 rounded-full bg-[#EBF3FC] text-[#1D4ED8] flex items-center justify-center">
                      <PhoneCall className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#111318]">
                        AI Outbound Reactivation · {auditRow.aiCallDate}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Voice + SMS sequence verified homeowner claim eligibility.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 h-6 w-6 rounded-full bg-[#EFEBF9] text-[#6D28D9] flex items-center justify-center">
                      <CalendarCheck2 className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#111318]">
                        Inspection Booked · {auditRow.bookedDate}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Auto-synced to field calendar and EagleView aerial queue.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 h-6 w-6 rounded-full bg-[#E8F5EE] text-[#15803D] flex items-center justify-center">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#111318]">
                        Current Attribution: {auditRow.status}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
