import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  CalendarDays,
  Check,
  CheckCircle2,
  MapPin,
  Navigation,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { BookingRecord, TeamMember } from '../types/roark';
import { formatCurrency } from '../utils/metrics';
import { formatShortDateLabel } from '../utils/calendar';
import { type BookingSortMode, sortBookingsForQueue } from '../utils/bookings';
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
  ScheduleBookingModal,
} from '../components/bookings/BookingModals';

interface BookingsPageProps {
  bookings: BookingRecord[];
  team: TeamMember[];
  onCreateBooking: (payload: Omit<BookingRecord, 'id' | 'status'>) => Promise<void>;
  onUpdateBooking: (
    bookingId: string,
    updates: Partial<Pick<BookingRecord, 'status' | 'date' | 'timeSlot' | 'inspectorName' | 'notes'>>,
  ) => Promise<void>;
  onDeleteBooking?: (bookingId: string) => Promise<void>;
  onBulkUpdateBookings: (
    bookingIds: string[],
    updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>,
  ) => Promise<void>;
  onOpenCalendar: () => void;
}

type QueueFilter = 'All' | 'Today' | BookingRecord['status'];

const FILTER_TABS: QueueFilter[] = ['All', 'Today', 'Confirmed', 'En Route', 'Completed', 'Rescheduled'];

export function BookingsPage({
  bookings,
  team,
  onCreateBooking,
  onUpdateBooking,
  onDeleteBooking,
  onBulkUpdateBookings,
  onOpenCalendar,
}: BookingsPageProps) {
  const todayIso = useMemo(
    () =>
      bookings.some((b) => b.date.startsWith('2026-12'))
        ? '2026-12-12'
        : new Date().toISOString().slice(0, 10),
    [bookings],
  );
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('All');
  const [inspectorFilter, setInspectorFilter] = useState<string>('All');
  const [sortMode, setSortMode] = useState<BookingSortMode>('priority');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const inspectors = useMemo(
    () => team.filter((m) => m.role === 'Inspection' || m.role === 'Project Manager'),
    [team],
  );

  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (inspectorFilter !== 'All' && b.inspectorName !== inspectorFilter) return false;
      if (q) {
        const hay =
          `${b.homeownerName} ${b.address} ${b.city} ${b.inspectionType} ${b.inspectorName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bookings, inspectorFilter, searchQuery]);

  const tabCounts = useMemo(() => {
    const counts: Record<QueueFilter, number> = {
      All: baseFiltered.length,
      Today: 0,
      Confirmed: 0,
      'En Route': 0,
      Completed: 0,
      Rescheduled: 0,
    };
    for (const b of baseFiltered) {
      if (b.date === todayIso) counts.Today += 1;
      counts[b.status] += 1;
    }
    return counts;
  }, [baseFiltered, todayIso]);

  const rows = useMemo(() => {
    const matching = baseFiltered.filter((b) => {
      if (queueFilter === 'All') return true;
      if (queueFilter === 'Today') return b.date === todayIso;
      return b.status === queueFilter;
    });
    return sortBookingsForQueue(matching, sortMode, todayIso);
  }, [baseFiltered, queueFilter, sortMode, todayIso]);

  const activeBooking = useMemo(
    () => bookings.find((b) => b.id === activeBookingId) ?? null,
    [bookings, activeBookingId],
  );

  const summary = useMemo(() => {
    const todayJobs = bookings.filter((b) => b.date === todayIso);
    const todayValue = todayJobs.reduce((sum, b) => sum + b.estimatedValue, 0);
    const enRouteList = bookings.filter((b) => b.status === 'En Route');
    const confirmedCount = bookings.filter((b) => b.status === 'Confirmed').length;
    const totalValue = bookings.reduce((sum, b) => sum + b.estimatedValue, 0);

    return {
      todayCount: todayJobs.length,
      todayValue,
      enRouteCount: enRouteList.length,
      enRouteLead: enRouteList[0]?.homeownerName ?? 'No crew currently en route',
      confirmedCount,
      totalCount: bookings.length,
      totalValue,
    };
  }, [bookings, todayIso]);

  const visibleIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  }

  function toggleRowSelection(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleQuickStatus(
    e: React.MouseEvent,
    bookingId: string,
    status: BookingRecord['status'],
  ) {
    e.stopPropagation();
    setBusyId(bookingId);
    try {
      await onUpdateBooking(bookingId, { status });
    } finally {
      setBusyId(null);
    }
  }

  async function handleBulkAction(updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>) {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkUpdateBookings(selectedIds, updates);
      setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  }

  function cycleScheduleSort() {
    setSortMode((prev) =>
      prev === 'priority' ? 'soonest' : prev === 'soonest' ? 'date_desc' : 'priority',
    );
  }

  return (
    <div className="space-y-5">
      {/* Clean Single-Elevation Summary Strip */}
      <section
        aria-label="Bookings overview summary"
        className="rounded-[20px] roark-card-rim grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#EEF1F6]"
      >
        <div className="px-5 py-4">
          <p className="text-[11.5px] font-medium text-[#64748B]">Today&apos;s Schedule</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-2xl font-bold tracking-tight text-[#111318] tabular-nums">
              {summary.todayCount}
            </span>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">
              {formatCurrency(summary.todayValue)}
            </span>
          </div>
        </div>

        <div className="px-5 py-4">
          <p className="text-[11.5px] font-medium text-[#64748B]">En Route Now</p>
          <div className="mt-1 flex items-baseline gap-2 min-w-0">
            <span className="font-display text-2xl font-bold tracking-tight text-[#111318] tabular-nums shrink-0">
              {summary.enRouteCount}
            </span>
            <span className="text-xs text-[#64748B] truncate">{summary.enRouteLead}</span>
          </div>
        </div>

        <div className="px-5 py-4">
          <p className="text-[11.5px] font-medium text-[#64748B]">Confirmed Queue</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-2xl font-bold tracking-tight text-[#111318] tabular-nums">
              {summary.confirmedCount}
            </span>
            <span className="text-xs text-[#64748B]">upcoming inspections</span>
          </div>
        </div>

        <div className="px-5 py-4">
          <p className="text-[11.5px] font-medium text-[#64748B]">Total Scheduled</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-2xl font-bold tracking-tight text-[#111318] tabular-nums">
              {formatCurrency(summary.totalValue)}
            </span>
            <span className="text-xs text-[#64748B] tabular-nums">
              {summary.totalCount} total
            </span>
          </div>
        </div>
      </section>

      {/* Minimal Single-Row Toolbar */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 min-w-0">
          <div className="relative w-44 2xl:w-56 max-w-full shrink-0">
            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search homeowner..."
              aria-label="Search bookings queue"
              className="h-9 w-full rounded-xl border border-[#E5E9F0] bg-white pl-8 pr-7 text-xs text-[#111318] placeholder:text-[#94A3B8] shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus:border-[#94A3B8] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#111318] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter bookings queue"
            className="flex flex-wrap sm:flex-nowrap items-center gap-0.5 rounded-xl border border-[#E5E9F0] bg-[#F4F6FA] p-0.5"
          >
            {FILTER_TABS.map((tab) => {
              const active = queueFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setQueueFilter(tab)}
                  className={`inline-flex items-center gap-1 px-2 2xl:px-2.5 py-1.5 rounded-[9px] text-[11.5px] 2xl:text-xs font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-[#111318] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-[#64748B] hover:text-[#111318]'
                  }`}
                >
                  <span>{tab}</span>
                  <span className="font-mono text-[10px] 2xl:text-[10.5px] text-[#94A3B8] tabular-nums">
                    {tabCounts[tab]}
                  </span>
                </button>
              );
            })}
          </div>

          <Select value={inspectorFilter} onValueChange={setInspectorFilter}>
            <SelectTrigger aria-label="Filter by field inspector" className="h-9 rounded-xl px-2.5 text-xs whitespace-nowrap">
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
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="secondary"
            className="h-9 px-3 rounded-xl whitespace-nowrap"
            onClick={onOpenCalendar}
          >
            <CalendarDays className="h-3.5 w-3.5 text-[#475569]" />
            Calendar
          </Button>

          <Button
            size="sm"
            className="h-9 px-3.5 rounded-xl whitespace-nowrap"
            onClick={() => setScheduleOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            Schedule Inspection
          </Button>
        </div>
      </div>

      {/* Contextual Bulk Dispatch Action Bar (Only Visible When Rows Checked) */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Bulk dispatch actions"
          className="rounded-2xl roark-obsidian-rim px-4 py-2.5 text-white flex flex-wrap items-center justify-between gap-3 animate-roark-in"
        >
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono font-bold tabular-nums">{selectedIds.length}</span>
            <span className="text-[#CBD5E1]">selected</span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[#94A3B8] hover:text-white underline cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkAction({ status: 'En Route' })}
              className="h-8 rounded-xl bg-white/10 hover:bg-white/20 px-3 text-xs font-medium text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Navigation className="h-3.5 w-3.5 text-[#FBBF24]" />
              Mark En Route
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkAction({ status: 'Completed' })}
              className="h-8 rounded-xl bg-[#22C55E]/20 hover:bg-[#22C55E]/30 border border-[#4ADE80]/30 px-3 text-xs font-medium text-[#86EFAC] transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Mark Completed
            </button>
            <Select
              value=""
              onValueChange={(insName) => {
                if (insName) void handleBulkAction({ inspectorName: insName });
              }}
            >
              <SelectTrigger
                aria-label="Bulk reassign inspector"
                className="h-8 rounded-xl border-white/15 bg-white/10 text-white hover:bg-white/15 px-3 text-xs"
              >
                <SelectValue placeholder="Reassign Crew..." />
              </SelectTrigger>
              <SelectContent>
                {inspectors.map((ins) => (
                  <SelectItem key={ins.id} value={ins.name}>
                    Assign to {ins.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* Clean Full-Width Bookings Table */}
      <section
        aria-label="Bookings dispatch queue"
        className="overflow-hidden rounded-[22px] roark-card-rim"
      >
        <div className="overflow-x-auto roark-scroll">
          <table className="w-full min-w-[780px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EEF1F6] bg-[#FAFBFD]/85 text-[11px] font-semibold tracking-[0.015em] text-[#64748B]">
                <th className="py-3 pl-5 pr-2 w-10">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={allVisibleSelected}
                    aria-label="Select all visible bookings"
                    onClick={toggleSelectAll}
                    className={`flex h-4 w-4 items-center justify-center rounded border transition-colors cursor-pointer ${
                      allVisibleSelected
                        ? 'bg-[#111318] border-[#111318] text-white'
                        : 'border-[#CBD5E1] bg-white hover:border-[#94A3B8]'
                    }`}
                  >
                    {allVisibleSelected && <Check className="h-3 w-3" />}
                  </button>
                </th>
                <th className="py-3 px-4">Homeowner &amp; Property</th>
                <th className="py-3 px-4 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={cycleScheduleSort}
                    className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                  >
                    Schedule <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-4">Inspection &amp; Crew</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() =>
                      setSortMode((prev) => (prev === 'value_desc' ? 'priority' : 'value_desc'))
                    }
                    className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                  >
                    Est. Value <ArrowDownUp className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 pl-4 pr-5 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F3F7] text-sm">
              {rows.map((booking) => {
                const style = BOOKING_STATUS_STYLES[booking.status];
                const isToday = booking.date === todayIso;
                const isChecked = selectedIds.includes(booking.id);
                const isBusy = busyId === booking.id;

                return (
                  <tr
                    key={booking.id}
                    onClick={() => setActiveBookingId(booking.id)}
                    className="transition-colors hover:bg-[#F8FAFD] cursor-pointer"
                  >
                    <td
                      className="py-3.5 pl-5 pr-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRowSelection(booking.id);
                      }}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        aria-label={`Select ${booking.homeownerName}`}
                        className={`flex h-4 w-4 items-center justify-center rounded border transition-colors cursor-pointer ${
                          isChecked
                            ? 'bg-[#111318] border-[#111318] text-white'
                            : 'border-[#CBD5E1] bg-white hover:border-[#94A3B8]'
                        }`}
                      >
                        {isChecked && <Check className="h-3 w-3" />}
                      </button>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#111318] text-[13.5px]">
                        {booking.homeownerName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-[#64748B]">
                        <MapPin className="h-3 w-3 shrink-0 text-[#94A3B8]" />
                        <span>
                          {booking.address}, {booking.city}
                        </span>
                      </p>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <p className="font-medium text-[#111318] text-[12.5px]">
                        {formatShortDateLabel(booking.date, true)}
                        {isToday && (
                          <span className="ml-1.5 font-mono text-[10.5px] font-semibold text-[#2563EB]">
                            Today
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
                        {booking.timeSlot}
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="text-[13px] font-medium text-[#1E293B]">
                        {booking.inspectionType}
                      </p>
                      <p className="mt-0.5 text-xs text-[#64748B]">{booking.inspectorName}</p>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${style.time}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                        {booking.status}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right font-mono text-[13.5px] font-bold text-[#111318] tabular-nums whitespace-nowrap">
                      {formatCurrency(booking.estimatedValue)}
                    </td>

                    <td className="py-3.5 pl-4 pr-5 text-right whitespace-nowrap">
                      {booking.status === 'Confirmed' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-8 px-3 text-xs"
                          disabled={isBusy}
                          onClick={(e) => handleQuickStatus(e, booking.id, 'En Route')}
                        >
                          Dispatch
                        </Button>
                      )}
                      {booking.status === 'En Route' && (
                        <Button
                          size="sm"
                          className="h-8 px-3 text-xs"
                          disabled={isBusy}
                          onClick={(e) => handleQuickStatus(e, booking.id, 'Completed')}
                        >
                          Complete
                        </Button>
                      )}
                      {booking.status === 'Rescheduled' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-8 px-3 text-xs"
                          disabled={isBusy}
                          onClick={(e) => handleQuickStatus(e, booking.id, 'Confirmed')}
                        >
                          Confirm
                        </Button>
                      )}
                      {booking.status === 'Completed' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 px-3 text-xs text-[#64748B]"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveBookingId(booking.id);
                          }}
                        >
                          Details
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}

              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <p className="text-sm font-medium text-[#475569]">
                      No bookings match your current filters.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-3"
                      onClick={() => {
                        setQueueFilter('All');
                        setInspectorFilter('All');
                        setSearchQuery('');
                      }}
                    >
                      Reset Filters
                    </Button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <BookingDetailModal
        booking={activeBooking}
        team={team}
        onClose={() => setActiveBookingId(null)}
        onUpdateBooking={onUpdateBooking}
        onDeleteBooking={onDeleteBooking}
      />

      <ScheduleBookingModal
        open={scheduleOpen}
        initialDate={todayIso}
        team={team}
        onOpenChange={setScheduleOpen}
        onCreateBooking={onCreateBooking}
        onBookedSuccess={() => {
          setQueueFilter('All');
        }}
      />
    </div>
  );
}
