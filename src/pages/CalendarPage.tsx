import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';
import type { BookingRecord, TeamMember } from '../types/roark';
import { formatCurrency } from '../utils/metrics';
import {
  buildMonthGrid,
  buildWeekGrid,
  CALENDAR_WEEKDAYS,
  formatCompactSlotTime,
  formatMonthLabel,
  formatShortDateLabel,
  formatWeekRangeLabel,
  groupBookingsByDate,
  parseIsoYearMonth,
  shiftIsoDateDays,
  shiftMonth,
  sortBookingsChronologically,
} from '../utils/calendar';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/primitives';
import {
  BOOKING_STATUS_STYLES,
  BookingDetailModal,
  DayAgendaModal,
  ScheduleBookingModal,
} from '../components/bookings/BookingModals';
import { WeekTimeGrid } from '../components/bookings/WeekTimeGrid';

interface CalendarPageProps {
  bookings: BookingRecord[];
  team: TeamMember[];
  onCreateBooking: (payload: Omit<BookingRecord, 'id' | 'status'>) => Promise<void>;
  onUpdateBooking: (
    bookingId: string,
    updates: Partial<Pick<BookingRecord, 'status' | 'date' | 'timeSlot' | 'inspectorName' | 'notes'>>,
  ) => Promise<void>;
  onDeleteBooking?: (bookingId: string) => Promise<void>;
}

type CalendarViewMode = 'month' | 'week';
type StatusFilter = 'All' | BookingRecord['status'];

const STATUS_OPTIONS: StatusFilter[] = ['All', 'Confirmed', 'En Route', 'Completed', 'Rescheduled'];

function getCompactValue(value: number): string {
  const k = value / 1000;
  return k >= 10 || Number.isInteger(k) ? `$${Math.round(k)}k` : `$${k.toFixed(1)}k`;
}

export function CalendarPage({
  bookings,
  team,
  onCreateBooking,
  onUpdateBooking,
  onDeleteBooking,
}: CalendarPageProps) {
  const todayIso = useMemo(
    () =>
      bookings.some((b) => b.date.startsWith('2026-12'))
        ? '2026-12-12'
        : new Date().toISOString().slice(0, 10),
    [bookings],
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [inspectorFilter, setInspectorFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [calendarMonth, setCalendarMonth] = useState<{ year: number; monthIndex0: number }>(() =>
    parseIsoYearMonth(todayIso),
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const [dayDialogDate, setDayDialogDate] = useState<string | null>(null);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleInitialDate, setScheduleInitialDate] = useState<string>(todayIso);
  const [scheduleInitialSlot, setScheduleInitialSlot] = useState<string | undefined>(undefined);

  const [draggedBookingId, setDraggedBookingId] = useState<string | null>(null);
  const [dropTargetDate, setDropTargetDate] = useState<string | null>(null);

  const inspectors = useMemo(
    () => team.filter((m) => m.role === 'Inspection' || m.role === 'Project Manager'),
    [team],
  );

  const searchAndInspectorFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortBookingsChronologically(
      bookings.filter((b) => {
        if (inspectorFilter !== 'All' && b.inspectorName !== inspectorFilter) return false;
        if (q) {
          const hay =
            `${b.homeownerName} ${b.address} ${b.city} ${b.inspectionType} ${b.inspectorName} ${b.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    );
  }, [bookings, inspectorFilter, searchQuery]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      All: searchAndInspectorFiltered.length,
      Confirmed: 0,
      'En Route': 0,
      Completed: 0,
      Rescheduled: 0,
    };
    for (const b of searchAndInspectorFiltered) {
      counts[b.status] += 1;
    }
    return counts;
  }, [searchAndInspectorFiltered]);

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return searchAndInspectorFiltered;
    return searchAndInspectorFiltered.filter((b) => b.status === statusFilter);
  }, [searchAndInspectorFiltered, statusFilter]);

  const bookingsByDate = useMemo(() => groupBookingsByDate(filtered), [filtered]);

  const monthGrid = useMemo(
    () => buildMonthGrid(calendarMonth.year, calendarMonth.monthIndex0, todayIso),
    [calendarMonth, todayIso],
  );
  const weekGrid = useMemo(() => buildWeekGrid(selectedDate, todayIso), [selectedDate, todayIso]);

  const activeMonthPrefix = `${calendarMonth.year}-${String(calendarMonth.monthIndex0 + 1).padStart(2, '0')}`;
  const visibleSummary = useMemo(() => {
    const relevant =
      viewMode === 'month'
        ? filtered.filter((b) => b.date.startsWith(activeMonthPrefix))
        : filtered.filter((b) => weekGrid.some((c) => c.isoDate === b.date));
    return {
      count: relevant.length,
      value: relevant.reduce((sum, b) => sum + b.estimatedValue, 0),
      todayCount: (bookingsByDate[todayIso] ?? []).length,
    };
  }, [filtered, viewMode, activeMonthPrefix, weekGrid, bookingsByDate, todayIso]);

  const activeBooking = useMemo(
    () => bookings.find((b) => b.id === activeBookingId) ?? null,
    [bookings, activeBookingId],
  );
  const dayDialogBookings = dayDialogDate ? bookingsByDate[dayDialogDate] ?? [] : [];

  function openScheduleForSlot(isoDate: string, timeSlot?: string) {
    setScheduleInitialDate(isoDate);
    setScheduleInitialSlot(timeSlot);
    setScheduleOpen(true);
  }

  function handleStepPeriod(delta: -1 | 1) {
    if (viewMode === 'month') {
      setCalendarMonth((prev) => shiftMonth(prev.year, prev.monthIndex0, delta));
    } else {
      const nextAnchor = shiftIsoDateDays(selectedDate, delta * 7);
      setSelectedDate(nextAnchor);
      setCalendarMonth(parseIsoYearMonth(nextAnchor));
    }
  }

  function handleJumpToday() {
    setCalendarMonth(parseIsoYearMonth(todayIso));
    setSelectedDate(todayIso);
    setActiveBookingId(null);
  }

  function handleSelectDay(isoDate: string) {
    setSelectedDate(isoDate);
    const parsed = parseIsoYearMonth(isoDate);
    if (parsed.year !== calendarMonth.year || parsed.monthIndex0 !== calendarMonth.monthIndex0) {
      setCalendarMonth(parsed);
    }
    setDayDialogDate(isoDate);
  }

  async function handleDropOnDay(targetIsoDate: string) {
    const bookingId = draggedBookingId;
    setDraggedBookingId(null);
    setDropTargetDate(null);
    if (!bookingId) return;
    const existing = bookings.find((b) => b.id === bookingId);
    if (!existing || existing.date === targetIsoDate) return;

    setSelectedDate(targetIsoDate);
    await onUpdateBooking(bookingId, {
      date: targetIsoDate,
      status: existing.status === 'Completed' ? existing.status : 'Rescheduled',
    });
  }

  const periodHeading =
    viewMode === 'month'
      ? formatMonthLabel(calendarMonth.year, calendarMonth.monthIndex0)
      : formatWeekRangeLabel(weekGrid);

  return (
    <div className="space-y-4">
      {/* Unified Single-Row Command Header */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h2 className="font-display text-[21px] font-bold tracking-[-0.03em] text-[#111318] whitespace-nowrap">
            {periodHeading}
          </h2>
          <div className="inline-flex items-center rounded-xl border border-[#E5E9F0] bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] shrink-0">
            <button
              type="button"
              aria-label={viewMode === 'month' ? 'Previous month' : 'Previous week'}
              onClick={() => handleStepPeriod(-1)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#475569] transition-colors hover:bg-[#F3F5F9] hover:text-[#111318] cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="px-2.5 h-7 rounded-lg text-xs font-semibold text-[#111318] transition-colors hover:bg-[#F3F5F9] cursor-pointer whitespace-nowrap"
            >
              Today
            </button>
            <button
              type="button"
              aria-label={viewMode === 'month' ? 'Next month' : 'Next week'}
              onClick={() => handleStepPeriod(1)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#475569] transition-colors hover:bg-[#F3F5F9] hover:text-[#111318] cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="hidden xl:flex items-center gap-1.5 text-xs text-[#64748B] tabular-nums whitespace-nowrap">
            <span className="font-semibold text-[#111318]">{visibleSummary.count}</span>
            <span>appts</span>
            <span aria-hidden="true" className="text-[#CBD5E1]">
              ·
            </span>
            <span className="font-mono font-semibold text-[#111318]">
              {formatCurrency(visibleSummary.value)}
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">
              ·
            </span>
            <span>{visibleSummary.todayCount} today</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative w-44">
            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search homeowner..."
              aria-label="Search calendar bookings"
              className="h-9 w-full rounded-xl border border-[#E5E9F0] bg-white pl-8 pr-6 text-xs text-[#111318] placeholder:text-[#94A3B8] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors focus:border-[#94A3B8] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear booking search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#111318] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <Select value={inspectorFilter} onValueChange={setInspectorFilter}>
            <SelectTrigger aria-label="Filter by field inspector" className="h-9 rounded-xl px-3 text-xs">
              <SelectValue placeholder="All Inspectors" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Inspectors</SelectItem>
              {inspectors.map((ins) => (
                <SelectItem key={ins.id} value={ins.name}>
                  {ins.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div
            role="group"
            aria-label="Calendar view mode"
            className="inline-flex items-center rounded-xl border border-[#E5E9F0] bg-[#F4F6FA] p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'month'
                  ? 'bg-white text-[#111318] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748B] hover:text-[#111318]'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'week'
                  ? 'bg-white text-[#111318] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#64748B] hover:text-[#111318]'
              }`}
            >
              Week
            </button>
          </div>

          <Button size="sm" className="h-9 px-3.5 rounded-xl" onClick={() => openScheduleForSlot(selectedDate)}>
            <Plus className="h-3.5 w-3.5" />
            Schedule Inspection
          </Button>
        </div>
      </div>

      {/* Single-Elevation Precision Calendar Surface */}
      <section
        aria-label="Monthly and weekly inspection calendar"
        className="w-full rounded-[22px] border border-[#E5E9F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03),0_16px_38px_-18px_rgba(15,23,42,0.09)] overflow-hidden"
      >
        {/* Integrated Status Filter Rail & Semantic Legend */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-[#EEF1F6] bg-[#FAFBFD]/85 flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Filter calendar by status" className="flex flex-wrap items-center gap-1">
            {STATUS_OPTIONS.map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#111318] text-white shadow-xs'
                      : 'text-[#64748B] hover:bg-[#EEF2F7]/70 hover:text-[#111318]'
                  }`}
                >
                  {st !== 'All' && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? 'bg-white' : BOOKING_STATUS_STYLES[st].dot
                      }`}
                    />
                  )}
                  <span>{st}</span>
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      active ? 'text-white/75' : 'text-[#94A3B8]'
                    }`}
                  >
                    {statusCounts[st]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="hidden md:flex items-center gap-3 text-[11px] text-[#64748B]">
            <span>Drag appointments to reschedule</span>
            <span aria-hidden="true" className="text-[#CBD5E1]">
              ·
            </span>
            <span>Click any slot to book</span>
          </div>
        </div>

        {viewMode === 'month' ? (
          <>
            <div className="grid grid-cols-7 border-b border-[#ECEFF4] bg-white">
              {CALENDAR_WEEKDAYS.map((day, idx) => (
                <div
                  key={day}
                  className={`py-2.5 px-3 text-[11.5px] font-semibold tracking-tight ${
                    idx === 0 || idx === 6 ? 'text-[#94A3B8]' : 'text-[#475569]'
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            <div
              role="grid"
              aria-label="Monthly calendar grid"
              className="grid grid-cols-7 gap-px bg-[#EEF1F6]"
            >
              {monthGrid.map((cell) => {
                const dayBookings = bookingsByDate[cell.isoDate] ?? [];
                const isSelected = selectedDate === cell.isoDate;
                const isDropOver = dropTargetDate === cell.isoDate;
                const dayRevenue = dayBookings.reduce((sum, b) => sum + b.estimatedValue, 0);

                return (
                  <div
                    key={cell.isoDate}
                    role="gridcell"
                    aria-selected={isSelected}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dropTargetDate !== cell.isoDate) {
                        setDropTargetDate(cell.isoDate);
                      }
                    }}
                    onDragLeave={() => {
                      if (dropTargetDate === cell.isoDate) {
                        setDropTargetDate(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleDropOnDay(cell.isoDate);
                    }}
                    className={`group relative min-h-[112px] p-1.5 sm:p-2 flex flex-col transition-colors ${
                      isDropOver
                        ? 'bg-[#EFF6FF] ring-2 ring-inset ring-[#2563EB]/55'
                        : isSelected
                          ? 'bg-[#F7FAFF] ring-1 ring-inset ring-[#3B82F6]/40'
                          : cell.inCurrentMonth
                            ? cell.isWeekend
                              ? 'bg-[#FCFDFF] hover:bg-[#F7F9FC]'
                              : 'bg-white hover:bg-[#FAFBFD]'
                            : 'bg-[#F8FAFC] hover:bg-[#F2F5FA]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <button
                        type="button"
                        onClick={() => handleSelectDay(cell.isoDate)}
                        aria-label={`Select ${formatShortDateLabel(cell.isoDate, true)}`}
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 font-mono text-[11.5px] font-semibold tabular-nums transition-colors cursor-pointer ${
                          cell.isToday
                            ? 'bg-[#111318] text-white shadow-xs'
                            : isSelected
                              ? 'bg-[#2563EB] text-white'
                              : cell.inCurrentMonth
                                ? 'text-[#111318] hover:bg-[#EEF2F7]'
                                : 'text-[#94A3B8] hover:bg-[#E2E8F0]/60'
                        }`}
                      >
                        {cell.dayNumber}
                      </button>

                      <div className="flex items-center gap-1">
                        {dayRevenue > 0 && (
                          <span className="hidden sm:inline font-mono text-[10px] font-medium text-[#64748B] tabular-nums">
                            {getCompactValue(dayRevenue)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => openScheduleForSlot(cell.isoDate)}
                          aria-label={`Schedule inspection on ${cell.isoDate}`}
                          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 inline-flex h-5 w-5 items-center justify-center rounded-md text-[#64748B] hover:bg-[#111318] hover:text-white transition-all cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1 flex-1">
                      {dayBookings.map((appt) => {
                        const style = BOOKING_STATUS_STYLES[appt.status];
                        const isFocused = activeBookingId === appt.id;
                        const isDragging = draggedBookingId === appt.id;

                        return (
                          <button
                            key={appt.id}
                            type="button"
                            draggable
                            onDragStart={() => setDraggedBookingId(appt.id)}
                            onDragEnd={() => {
                              setDraggedBookingId(null);
                              setDropTargetDate(null);
                            }}
                            onClick={() => {
                              setSelectedDate(appt.date);
                              setActiveBookingId(appt.id);
                            }}
                            title={`${appt.timeSlot} · ${appt.homeownerName} · ${appt.inspectionType} (${appt.inspectorName}) · ${formatCurrency(appt.estimatedValue)}`}
                            className={`group/appt w-full flex items-center justify-between gap-1 rounded-[7px] border px-1.5 py-[4.5px] text-left transition-all cursor-grab active:cursor-grabbing ${style.surface} ${
                              isFocused ? 'ring-1.5 ring-[#111318]' : ''
                            } ${isDragging ? 'opacity-45' : ''}`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`font-mono text-[10px] font-semibold shrink-0 tabular-nums ${style.time}`}
                              >
                                {formatCompactSlotTime(appt.timeSlot)}
                              </span>
                              <span className="truncate text-[11px] font-semibold leading-none">
                                {appt.homeownerName}
                              </span>
                            </div>
                            <span className="hidden group-hover/appt:inline shrink-0 font-mono text-[9.5px] opacity-75 tabular-nums">
                              {getCompactValue(appt.estimatedValue)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <WeekTimeGrid
            weekCells={weekGrid}
            bookingsByDate={bookingsByDate}
            activeBookingId={activeBookingId}
            onSelectBooking={(appt) => {
              setSelectedDate(appt.date);
              setActiveBookingId(appt.id);
            }}
            onSelectDay={handleSelectDay}
            onScheduleSlot={(isoDate, timeSlot) => openScheduleForSlot(isoDate, timeSlot)}
          />
        )}
      </section>

      <BookingDetailModal
        booking={activeBooking}
        team={team}
        onClose={() => setActiveBookingId(null)}
        onUpdateBooking={onUpdateBooking}
        onDeleteBooking={onDeleteBooking}
      />

      <DayAgendaModal
        dateIso={dayDialogDate}
        dayBookings={dayDialogBookings}
        onClose={() => setDayDialogDate(null)}
        onSelectBooking={(appt) => setActiveBookingId(appt.id)}
        onScheduleOnDate={(isoDate) => openScheduleForSlot(isoDate)}
      />

      <ScheduleBookingModal
        open={scheduleOpen}
        initialDate={scheduleInitialDate}
        initialTimeSlot={scheduleInitialSlot}
        team={team}
        onOpenChange={setScheduleOpen}
        onCreateBooking={onCreateBooking}
        onBookedSuccess={(bookedDate) => {
          setSelectedDate(bookedDate);
          setCalendarMonth(parseIsoYearMonth(bookedDate));
        }}
      />
    </div>
  );
}
