import React from 'react';
import type { BookingRecord } from '../../types/roark';
import {
  CALENDAR_WEEKDAYS,
  type CalendarDayCell,
  parseTimeSlotRangeMinutes,
} from '../../utils/calendar';
import { formatCurrency } from '../../utils/metrics';
import { BOOKING_STATUS_STYLES } from './BookingModals';

interface WeekTimeGridProps {
  weekCells: CalendarDayCell[];
  bookingsByDate: Record<string, BookingRecord[]>;
  activeBookingId: string | null;
  onSelectBooking: (booking: BookingRecord) => void;
  onSelectDay: (isoDate: string) => void;
  onScheduleSlot: (isoDate: string, timeSlot: string) => void;
}

const START_HOUR = 8; // 8:00 AM
const END_HOUR = 18; // 6:00 PM
const HOUR_HEIGHT = 56;
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i);

function formatHourLabel(hour24: number): string {
  if (hour24 === 12) return '12 PM';
  return hour24 > 12 ? `${hour24 - 12} PM` : `${hour24} AM`;
}

function formatHourWindow(hour24: number): string {
  const start = formatHourLabel(hour24).replace(' ', ':00 ');
  const end = formatHourLabel(hour24 + 1).replace(' ', ':00 ');
  return `${start} - ${end}`;
}

export function WeekTimeGrid({
  weekCells,
  bookingsByDate,
  activeBookingId,
  onSelectBooking,
  onSelectDay,
  onScheduleSlot,
}: WeekTimeGridProps) {
  const currentTimeMinutes = 12 * 60 + 30; // 12:30 PM local reference on Dec 12
  const currentTimeTop = ((currentTimeMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT;

  return (
    <div className="overflow-x-auto roark-scroll">
      <div className="min-w-[820px]">
        {/* Day Column Headers */}
        <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] border-b border-[#ECEFF4] bg-[#FAFBFD]/85">
          <div className="py-3 px-2 text-right font-mono text-[10px] font-medium text-[#94A3B8]">
            CST
          </div>
          {weekCells.map((cell, idx) => {
            const dayCount = (bookingsByDate[cell.isoDate] ?? []).length;
            return (
              <button
                key={cell.isoDate}
                type="button"
                onClick={() => onSelectDay(cell.isoDate)}
                className={`py-2.5 px-3 border-l border-[#EEF1F6] flex items-center justify-between text-left transition-colors hover:bg-[#F3F6FA] cursor-pointer ${
                  cell.isToday ? 'bg-[#F5F9FF]' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-[#64748B]">
                    {CALENDAR_WEEKDAYS[idx]}
                  </span>
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 font-mono text-xs font-semibold tabular-nums ${
                      cell.isToday ? 'bg-[#111318] text-white' : 'text-[#111318]'
                    }`}
                  >
                    {cell.dayNumber}
                  </span>
                </div>
                {dayCount > 0 && (
                  <span className="font-mono text-[10px] font-medium text-[#64748B] tabular-nums">
                    {dayCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Hourly Schedule Canvas */}
        <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] relative bg-white">
          {/* Time Axis Gutter */}
          <div className="relative border-r border-[#EEF1F6] bg-[#FCFDFE]">
            {HOURS.map((hr) => (
              <div
                key={hr}
                style={{ height: `${HOUR_HEIGHT}px` }}
                className="relative pr-2.5 text-right"
              >
                <span className="relative -top-2 font-mono text-[10.5px] font-medium text-[#94A3B8] tabular-nums">
                  {formatHourLabel(hr)}
                </span>
              </div>
            ))}
          </div>

          {/* 7 Day Columns */}
          {weekCells.map((cell) => {
            const dayBookings = bookingsByDate[cell.isoDate] ?? [];
            return (
              <div
                key={cell.isoDate}
                className={`relative border-l border-[#EEF1F6] ${
                  cell.isToday ? 'bg-[#F8FAFF]/55' : cell.isWeekend ? 'bg-[#FCFDFE]' : 'bg-white'
                }`}
                style={{ height: `${HOURS.length * HOUR_HEIGHT}px` }}
              >
                {/* Hour Slot Click Targets */}
                {HOURS.map((hr) => (
                  <button
                    key={hr}
                    type="button"
                    aria-label={`Schedule on ${cell.isoDate} at ${formatHourLabel(hr)}`}
                    onClick={() => onScheduleSlot(cell.isoDate, formatHourWindow(hr))}
                    style={{ height: `${HOUR_HEIGHT}px` }}
                    className="block w-full border-b border-[#F2F4F8] transition-colors hover:bg-[#F1F5FF]/55 cursor-pointer"
                  />
                ))}

                {/* Current Time Indicator on Today */}
                {cell.isToday && currentTimeTop >= 0 && currentTimeTop <= HOURS.length * HOUR_HEIGHT && (
                  <div
                    aria-hidden="true"
                    style={{ top: `${currentTimeTop}px` }}
                    className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                  >
                    <span className="-ml-1 h-2 w-2 rounded-full bg-[#2563EB]" />
                    <div className="h-[1.5px] w-full bg-[#2563EB]/80" />
                  </div>
                )}

                {/* Proportional Time-Blocked Appointments */}
                {dayBookings.map((appt) => {
                  const { startMin, endMin } = parseTimeSlotRangeMinutes(appt.timeSlot);
                  const clampedStart = Math.max(START_HOUR * 60, Math.min(END_HOUR * 60 - 30, startMin));
                  const durationMin = Math.max(45, endMin - startMin);
                  const top = ((clampedStart - START_HOUR * 60) / 60) * HOUR_HEIGHT + 2;
                  const height = Math.max(44, (durationMin / 60) * HOUR_HEIGHT - 4);
                  const style = BOOKING_STATUS_STYLES[appt.status];
                  const isFocused = activeBookingId === appt.id;

                  return (
                    <button
                      key={appt.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectBooking(appt);
                      }}
                      style={{ top: `${top}px`, height: `${height}px` }}
                      className={`absolute inset-x-1.5 z-20 rounded-xl border px-2.5 py-1.5 text-left transition-all flex flex-col justify-between overflow-hidden cursor-pointer shadow-[0_1px_3px_rgba(15,23,42,0.05)] ${style.surface} ${
                        isFocused ? 'ring-2 ring-[#111318]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="truncate text-[11.5px] font-semibold leading-tight">
                          {appt.homeownerName}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] font-semibold opacity-75 tabular-nums">
                          {formatCurrency(appt.estimatedValue)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 text-[10px] opacity-85 min-w-0">
                        <span className="truncate font-medium">
                          {appt.inspectorName.split(' ')[0]} · {appt.timeSlot.split('-')[0].trim()}
                        </span>
                        <span className={`shrink-0 font-mono font-semibold ${style.time}`}>
                          {appt.status}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
