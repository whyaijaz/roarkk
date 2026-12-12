import type { BookingRecord, TeamMember } from '../types/roark';
import { parseTimeSlotMinutes } from './calendar';

export type BookingSortMode = 'priority' | 'soonest' | 'value_desc' | 'date_desc';

function statusPriorityWeight(status: BookingRecord['status']): number {
  switch (status) {
    case 'En Route':
      return 0;
    case 'Confirmed':
      return 1;
    case 'Rescheduled':
      return 2;
    case 'Completed':
      return 3;
  }
}

/**
 * Orders bookings for field dispatchers:
 * - 'priority': Today's active jobs first (En Route -> Confirmed), then upcoming dates chronologically, then completed history (newest first).
 * - 'soonest': Strict chronological ascending.
 * - 'date_desc': Newest dates first.
 * - 'value_desc': Highest roof estimate first.
 */
export function sortBookingsForQueue(
  bookings: BookingRecord[],
  mode: BookingSortMode = 'priority',
  todayIso = '2026-12-12',
): BookingRecord[] {
  return [...bookings].sort((a, b) => {
    if (mode === 'value_desc') {
      const valDiff = b.estimatedValue - a.estimatedValue;
      if (valDiff !== 0) return valDiff;
      return a.date.localeCompare(b.date);
    }

    if (mode === 'soonest') {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
    }

    if (mode === 'date_desc') {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return parseTimeSlotMinutes(b.timeSlot) - parseTimeSlotMinutes(a.timeSlot);
    }

    // Priority dispatch order
    const aBucket =
      a.date === todayIso && a.status !== 'Completed'
        ? 0
        : a.date >= todayIso && a.status !== 'Completed'
          ? 1
          : a.status !== 'Completed'
            ? 2
            : 3;
    const bBucket =
      b.date === todayIso && b.status !== 'Completed'
        ? 0
        : b.date >= todayIso && b.status !== 'Completed'
          ? 1
          : b.status !== 'Completed'
            ? 2
            : 3;

    if (aBucket !== bBucket) return aBucket - bBucket;

    if (aBucket === 0) {
      const sw = statusPriorityWeight(a.status) - statusPriorityWeight(b.status);
      if (sw !== 0) return sw;
      return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
    }

    if (aBucket === 1 || aBucket === 2) {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
    }

    // Completed history: most recent first
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return parseTimeSlotMinutes(b.timeSlot) - parseTimeSlotMinutes(a.timeSlot);
  });
}

export interface CrewLoadStat {
  member: TeamMember;
  totalCount: number;
  openCount: number;
  completedCount: number;
  totalValue: number;
  loadPct: number;
}

export function computeCrewDispatchLoad(
  bookings: BookingRecord[],
  inspectors: TeamMember[],
): CrewLoadStat[] {
  const raw = inspectors.map((member) => {
    const assigned = bookings.filter((b) => b.inspectorName === member.name);
    const openCount = assigned.filter((b) => b.status !== 'Completed').length;
    const completedCount = assigned.length - openCount;
    const totalValue = assigned.reduce((sum, b) => sum + b.estimatedValue, 0);
    return {
      member,
      totalCount: assigned.length,
      openCount,
      completedCount,
      totalValue,
    };
  });

  const maxTotal = Math.max(1, ...raw.map((r) => r.totalCount));
  return raw.map((r) => ({
    ...r,
    loadPct: Math.round((r.totalCount / maxTotal) * 100),
  }));
}
