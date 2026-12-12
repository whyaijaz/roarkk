import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthGrid,
  buildWeekGrid,
  formatCompactSlotTime,
  formatMonthLabel,
  formatShortDateLabel,
  formatWeekRangeLabel,
  groupBookingsByDate,
  parseTimeSlotMinutes,
  parseTimeSlotRangeMinutes,
  shiftIsoDateDays,
  shiftMonth,
} from './calendar';
import type { BookingRecord } from '../types/roark';

test('buildMonthGrid renders exact December 2026 Sun-Sat alignment', () => {
  const grid = buildMonthGrid(2026, 11, '2026-12-12');
  // Dec 1, 2026 is Tuesday -> starts Sun Nov 29; Dec 31 is Thursday -> ends Sat Jan 2 (35 cells)
  assert.equal(grid.length, 35);
  assert.equal(grid[0].isoDate, '2026-11-29');
  assert.equal(grid[0].inCurrentMonth, false);
  assert.equal(grid[2].isoDate, '2026-12-01');
  assert.equal(grid[2].inCurrentMonth, true);
  assert.equal(grid[13].isoDate, '2026-12-12');
  assert.equal(grid[13].isToday, true);
  assert.equal(grid[32].isoDate, '2026-12-31');
  assert.equal(grid[34].isoDate, '2027-01-02');
  assert.equal(grid[34].inCurrentMonth, false);
});

test('buildMonthGrid handles leap-year February 2024 vs February 2026', () => {
  const feb2024 = buildMonthGrid(2024, 1);
  assert.equal(feb2024.some((d) => d.isoDate === '2024-02-29' && d.inCurrentMonth), true);

  const feb2026 = buildMonthGrid(2026, 1);
  // Feb 1 2026 is Sunday and Feb 28 2026 is Saturday -> exact 28-cell grid
  assert.equal(feb2026.length, 28);
  assert.equal(feb2026.some((d) => d.isoDate === '2026-02-29'), false);
});

test('shiftMonth and date formatters handle year boundaries accurately', () => {
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, monthIndex0: 11 });
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, monthIndex0: 0 });
  assert.equal(formatMonthLabel(2026, 11), 'December 2026');
  assert.equal(formatShortDateLabel('2026-12-12', true), 'Sat, Dec 12');
  assert.equal(formatCompactSlotTime('2:00 PM - 3:00 PM'), '2p');
  assert.equal(formatCompactSlotTime('10:30 AM - 11:30 AM'), '10:30a');
});

test('buildWeekGrid, shiftIsoDateDays, and parseTimeSlotRangeMinutes compute week layouts cleanly', () => {
  const week = buildWeekGrid('2026-12-12', '2026-12-12');
  assert.equal(week.length, 7);
  assert.equal(week[0].isoDate, '2026-12-06');
  assert.equal(week[6].isoDate, '2026-12-12');
  assert.equal(week[6].isToday, true);
  assert.equal(formatWeekRangeLabel(week), 'Dec 6 – 12, 2026');

  assert.equal(shiftIsoDateDays('2026-12-12', 7), '2026-12-19');
  assert.equal(shiftIsoDateDays('2026-12-02', -7), '2026-11-25');
  assert.deepEqual(parseTimeSlotRangeMinutes('1:30 PM - 3:00 PM'), {
    startMin: 810,
    endMin: 900,
  });
});

test('groupBookingsByDate groups and sorts appointments chronologically', () => {
  const sample: BookingRecord[] = [
    {
      id: 'b2',
      homeownerName: 'Afternoon Lead',
      address: '100 Main St',
      city: 'Plano, TX',
      date: '2026-12-12',
      timeSlot: '3:30 PM - 4:30 PM',
      inspectorName: 'Derek Cole',
      inspectionType: 'Drone + Physical',
      estimatedValue: 30000,
      status: 'Confirmed',
      notes: '',
    },
    {
      id: 'b1',
      homeownerName: 'Morning Lead',
      address: '200 Elm St',
      city: 'Frisco, TX',
      date: '2026-12-12',
      timeSlot: '9:00 AM - 10:00 AM',
      inspectorName: 'Mateo Alvarez',
      inspectionType: 'Hail Claim Audit',
      estimatedValue: 22000,
      status: 'Completed',
      notes: '',
    },
  ];

  assert.equal(parseTimeSlotMinutes('9:00 AM - 10:00 AM'), 540);
  assert.equal(parseTimeSlotMinutes('3:30 PM - 4:30 PM'), 930);

  const grouped = groupBookingsByDate(sample);
  assert.equal(grouped['2026-12-12'].length, 2);
  assert.equal(grouped['2026-12-12'][0].id, 'b1');
  assert.equal(grouped['2026-12-12'][1].id, 'b2');
});
