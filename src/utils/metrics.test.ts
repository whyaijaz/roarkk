import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLedgerSummary,
  computeOverviewKpis,
  filterLedgerRows,
  groupLeadsByStage,
} from './metrics';
import { PIPELINE_STAGES, type DailyRevenuePoint, type Lead, type RevenueLedgerRow } from '../types/roark';

const sampleLeads: Lead[] = [
  {
    id: 'l1',
    name: 'Sarah Martinez',
    phone: '(972) 555-0148',
    email: 'sarah.m@example.com',
    address: '4812 Preston Meadow Dr',
    city: 'Plano, TX',
    jobValue: 24800,
    roarkScore: 94,
    stage: 'Booked',
    source: 'Hail Outbound',
    roofSummary: 'Hail damage, 14-year-old shingle, insurance claim',
    insuranceCarrier: 'State Farm',
    speedToLeadSeconds: 11,
    assignedRep: 'Derek Cole',
    avatarColor: '#3B82F6',
    lastTouch: '2 mins ago',
    createdAt: '2026-12-12T10:58:00Z',
  },
  {
    id: 'l2',
    name: 'Marcus Vance',
    phone: '(214) 555-0192',
    email: 'mvance@example.com',
    address: '904 Cypress Bend Ct',
    city: 'Frisco, TX',
    jobValue: 47000,
    roarkScore: 98,
    stage: 'Closed',
    source: 'Storm Reactivation',
    roofSummary: 'Class 4 impact shingle upgrade, approved supplement',
    insuranceCarrier: 'Allstate',
    speedToLeadSeconds: 13,
    assignedRep: 'Hannah Cho',
    avatarColor: '#16A34A',
    lastTouch: '1 hr ago',
    createdAt: '2026-12-02T14:20:00Z',
  },
];

const sampleLedger: RevenueLedgerRow[] = [
  {
    id: 'rev1',
    leadName: 'Marcus & Elena Vance',
    city: 'Frisco, TX',
    originalStatus: 'Dead 120 days',
    aiCallDate: '2026-12-01',
    bookedDate: '2026-12-02',
    jobValue: 47000,
    roarkFee: 797,
    status: 'Closed Won',
    leadSource: 'Storm Reactivation',
    roofNotes: 'Hail damage, 14-year-old shingle, insurance claim',
    isFeaturedRoi: true,
  },
  {
    id: 'rev2',
    leadName: 'Prior Month Sample',
    city: 'Allen, TX',
    originalStatus: 'Dead 90 days',
    aiCallDate: '2026-11-10',
    bookedDate: '2026-11-12',
    jobValue: 21000,
    roarkFee: 497,
    status: 'Closed Won',
    leadSource: 'Aged CRM',
    roofNotes: 'Ridge vent & valley flashing replacement',
  },
];

const sampleDaily: DailyRevenuePoint[] = [
  {
    day: 'Dec 01',
    date: '2026-12-01',
    currentMonth: 47000,
    lastMonth: 23500,
    leadsHandled: 100,
    inspectionsBooked: 65,
  },
];

test('computeOverviewKpis computes month recovery, speed-to-lead, and ROI accurately', () => {
  const kpis = computeOverviewKpis(sampleLeads, sampleLedger, sampleDaily, '2026-12');
  assert.equal(kpis.recoveredThisMonth, 47000);
  assert.equal(kpis.recoveredLastMonth, 23500);
  assert.equal(kpis.recoveryDeltaPct, 100);
  assert.equal(kpis.avgSpeedToLeadSeconds, 12);
  assert.equal(kpis.featuredPaidAmount, 797);
  assert.equal(kpis.featuredRecoveredAmount, 47000);
  assert.equal(kpis.activePipelineValue, 24800);
});

test('groupLeadsByStage buckets leads and sums stage revenue', () => {
  const grouped = groupLeadsByStage(sampleLeads, PIPELINE_STAGES);
  assert.equal(grouped.Booked.items.length, 1);
  assert.equal(grouped.Booked.totalValue, 24800);
  assert.equal(grouped.Closed.items.length, 1);
  assert.equal(grouped.Closed.totalValue, 47000);
  assert.equal(grouped.New.items.length, 0);
});

test('filterLedgerRows filters by date range, status, source, and search', () => {
  const thisMonth = filterLedgerRows(
    sampleLedger,
    { search: '', dateRange: 'this_month', status: 'All', source: 'All' },
    '2026-12-12',
  );
  assert.equal(thisMonth.length, 1);
  assert.equal(thisMonth[0].id, 'rev1');

  const allTime = filterLedgerRows(
    sampleLedger,
    { search: 'Allen', dateRange: 'all', status: 'Closed Won', source: 'Aged CRM' },
    '2026-12-12',
  );
  assert.equal(allTime.length, 1);
  assert.equal(allTime[0].id, 'rev2');

  const summary = computeLedgerSummary(sampleLedger);
  assert.equal(summary.totalJobValue, 68000);
  assert.equal(summary.totalRoarkFees, 1294);
});

test('computeOverviewKpis returns zeroed metrics for empty fresh workspace and dynamic SLA/mix for active workspace', () => {
  const empty = computeOverviewKpis([], [], [], '2026-12', []);
  assert.equal(empty.recoveredThisMonth, 0);
  assert.equal(empty.totalLeadsHandled, 0);
  assert.equal(empty.avgSpeedToLeadSeconds, 0);
  assert.equal(empty.channelMix.voicePct, 0);
  assert.equal(empty.speedBars.length, 0);

  const active = computeOverviewKpis(sampleLeads, sampleLedger, sampleDaily, '2026-12');
  assert.equal(active.slaCompliancePct, 100);
  assert.equal(active.speedBars.length, 2);
  assert.equal(active.channelMix.voicePct + active.channelMix.smsPct + active.channelMix.lsaPct, 100);
});

