import type { BookingRecord } from '../types/roark';

export interface CalendarDayCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CALENDAR_WEEKDAYS = SHORT_WEEKDAYS;

function toIsoUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Generates an exact Sun-Sat calendar grid (35 or 42 days) for a given year and 0-based month.
 * Uses UTC arithmetic so timezone offsets never shift a calendar day.
 */
export function buildMonthGrid(
  year: number,
  monthIndex0: number,
  todayIso = '2026-12-12',
): CalendarDayCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex0, 1));
  const lastOfMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0));

  const startOffset = firstOfMonth.getUTCDay(); // 0=Sun .. 6=Sat
  const daysInMonth = lastOfMonth.getUTCDate();
  const endWeekday = lastOfMonth.getUTCDay();
  const trailingDays = 6 - endWeekday;
  const totalCells = startOffset + daysInMonth + trailingDays;

  const gridStart = new Date(Date.UTC(year, monthIndex0, 1 - startOffset));
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < totalCells; i++) {
    const cur = new Date(gridStart.getTime() + i * 86_400_000);
    const isoDate = toIsoUtc(cur);
    const weekday = cur.getUTCDay();
    cells.push({
      isoDate,
      dayNumber: cur.getUTCDate(),
      inCurrentMonth: cur.getUTCFullYear() === year && cur.getUTCMonth() === monthIndex0,
      isToday: isoDate === todayIso,
      isWeekend: weekday === 0 || weekday === 6,
    });
  }

  return cells;
}

export function shiftMonth(
  year: number,
  monthIndex0: number,
  delta: number,
): { year: number; monthIndex0: number } {
  const d = new Date(Date.UTC(year, monthIndex0 + delta, 1));
  return {
    year: d.getUTCFullYear(),
    monthIndex0: d.getUTCMonth(),
  };
}

export function parseIsoYearMonth(isoDate: string): { year: number; monthIndex0: number } {
  const [yStr, mStr] = isoDate.split('-');
  const year = Number(yStr) || 2026;
  const monthIndex0 = Math.max(0, Math.min(11, (Number(mStr) || 12) - 1));
  return { year, monthIndex0 };
}

export function formatMonthLabel(year: number, monthIndex0: number): string {
  const name = MONTH_NAMES[monthIndex0] ?? 'December';
  return `${name} ${year}`;
}

export function formatShortDateLabel(isoDate: string, includeWeekday = false): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const monthIndex0 = (Number(mStr) || 1) - 1;
  const day = Number(dStr);
  if (!year || !day) return isoDate;
  const monthShort = SHORT_MONTHS[monthIndex0] ?? '';
  if (!includeWeekday) return `${monthShort} ${day}`;
  const weekday = SHORT_WEEKDAYS[new Date(Date.UTC(year, monthIndex0, day)).getUTCDay()] ?? '';
  return `${weekday}, ${monthShort} ${day}`;
}

export function parseTimeSlotMinutes(timeSlot: string): number {
  const match = timeSlot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return 12 * 60;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3].toUpperCase();
  if (meridiem === 'PM' && hours !== 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

export function parseTimeSlotRangeMinutes(timeSlot: string): {
  startMin: number;
  endMin: number;
} {
  const parts = timeSlot.split('-').map((p) => p.trim());
  const startMin = parseTimeSlotMinutes(parts[0] || timeSlot);
  if (parts[1]) {
    const endMin = parseTimeSlotMinutes(parts[1]);
    if (endMin > startMin) {
      return { startMin, endMin };
    }
  }
  return { startMin, endMin: startMin + 60 };
}

export function buildWeekGrid(
  anchorIsoDate: string,
  todayIso = '2026-12-12',
): CalendarDayCell[] {
  const [yStr, mStr, dStr] = anchorIsoDate.split('-');
  const year = Number(yStr) || 2026;
  const monthIndex0 = (Number(mStr) || 12) - 1;
  const day = Number(dStr) || 12;
  const anchor = new Date(Date.UTC(year, monthIndex0, day));
  const weekday = anchor.getUTCDay();
  const weekStart = new Date(anchor.getTime() - weekday * 86_400_000);

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(weekStart.getTime() + i * 86_400_000);
    const isoDate = toIsoUtc(cur);
    const wd = cur.getUTCDay();
    cells.push({
      isoDate,
      dayNumber: cur.getUTCDate(),
      inCurrentMonth: cur.getUTCFullYear() === year && cur.getUTCMonth() === monthIndex0,
      isToday: isoDate === todayIso,
      isWeekend: wd === 0 || wd === 6,
    });
  }
  return cells;
}

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr) || 2026;
  const monthIndex0 = (Number(mStr) || 12) - 1;
  const day = Number(dStr) || 12;
  const d = new Date(Date.UTC(year, monthIndex0, day + deltaDays));
  return toIsoUtc(d);
}

export function formatWeekRangeLabel(weekCells: CalendarDayCell[]): string {
  if (weekCells.length === 0) return '';
  const first = weekCells[0].isoDate;
  const last = weekCells[weekCells.length - 1].isoDate;
  const [fy, fm, fd] = first.split('-').map(Number);
  const [ly, lm, ld] = last.split('-').map(Number);
  const startMonth = SHORT_MONTHS[(fm || 1) - 1] ?? '';
  const endMonth = SHORT_MONTHS[(lm || 1) - 1] ?? '';
  if (fy === ly && fm === lm) {
    return `${startMonth} ${fd} – ${ld}, ${fy}`;
  }
  if (fy === ly) {
    return `${startMonth} ${fd} – ${endMonth} ${ld}, ${fy}`;
  }
  return `${startMonth} ${fd}, ${fy} – ${endMonth} ${ld}, ${ly}`;
}

export function formatCompactSlotTime(timeSlot: string): string {
  const match = timeSlot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return timeSlot.slice(0, 7);
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = match[3].toLowerCase().startsWith('p') ? 'p' : 'a';
  return minutes === '00' ? `${hours}${suffix}` : `${hours}:${minutes}${suffix}`;
}

export function sortBookingsChronologically(bookings: BookingRecord[]): BookingRecord[] {
  return [...bookings].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
  });
}

export function groupBookingsByDate(
  bookings: BookingRecord[],
): Record<string, BookingRecord[]> {
  const grouped: Record<string, BookingRecord[]> = {};
  for (const booking of sortBookingsChronologically(bookings)) {
    if (!grouped[booking.date]) {
      grouped[booking.date] = [];
    }
    grouped[booking.date].push(booking);
  }
  return grouped;
}
