import React, { useEffect, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { BookingRecord, TeamMember } from '../../types/roark';
import { formatCurrency } from '../../utils/metrics';
import { formatShortDateLabel } from '../../utils/calendar';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/primitives';

export const BOOKING_STATUS_STYLES: Record<
  BookingRecord['status'],
  {
    surface: string;
    time: string;
    badge: string;
    dot: string;
  }
> = {
  Confirmed: {
    surface: 'bg-[#EFF6FF] hover:bg-[#E1EFFE] border-[#DBEAFE] text-[#0F172A]',
    time: 'text-[#1D4ED8]',
    badge: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    dot: 'bg-[#2563EB]',
  },
  'En Route': {
    surface: 'bg-[#FEF6E7] hover:bg-[#FDECC8] border-[#FDE68A] text-[#451A03]',
    time: 'text-[#B45309]',
    badge: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    dot: 'bg-[#D97706]',
  },
  Completed: {
    surface: 'bg-[#ECFDF5] hover:bg-[#DCFCE7] border-[#D1FAE5] text-[#064E3B]',
    time: 'text-[#15803D]',
    badge: 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]',
    dot: 'bg-[#16A34A]',
  },
  Rescheduled: {
    surface: 'bg-[#F1F5F9] hover:bg-[#E2E8F0]/80 border-[#E2E8F0] text-[#334155]',
    time: 'text-[#64748B]',
    badge: 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]',
    dot: 'bg-[#64748B]',
  },
};

export const INSPECTION_TYPES: BookingRecord['inspectionType'][] = [
  'Hail Claim Audit',
  'Drone + Physical',
  'Commercial Core Sample',
  'Emergency Tarp + Bid',
];

const TIME_WINDOWS = [
  '8:00 AM - 9:00 AM',
  '9:00 AM - 10:30 AM',
  '10:00 AM - 11:00 AM',
  '11:00 AM - 12:00 PM',
  '1:00 PM - 2:00 PM',
  '2:00 PM - 3:00 PM',
  '3:30 PM - 4:30 PM',
  '4:30 PM - 5:30 PM',
];

interface BookingDetailModalProps {
  booking: BookingRecord | null;
  team: TeamMember[];
  onClose: () => void;
  onUpdateBooking: (
    bookingId: string,
    updates: Partial<Pick<BookingRecord, 'status' | 'date' | 'timeSlot' | 'inspectorName' | 'notes'>>,
  ) => Promise<void>;
  onDeleteBooking?: (bookingId: string) => Promise<void>;
}

export function BookingDetailModal({
  booking,
  team,
  onClose,
  onUpdateBooking,
  onDeleteBooking,
}: BookingDetailModalProps) {
  const [rescheduling, setRescheduling] = useState(false);
  const [nextDate, setNextDate] = useState('');
  const [nextTimeSlot, setNextTimeSlot] = useState('');
  const [nextInspector, setNextInspector] = useState('');
  const [nextNotes, setNextNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (booking) {
      setRescheduling(false);
      setConfirmDelete(false);
      setNextDate(booking.date);
      setNextTimeSlot(booking.timeSlot);
      setNextInspector(booking.inspectorName);
      setNextNotes(booking.notes);
    }
  }, [booking]);

  async function handleStatusChange(status: BookingRecord['status']) {
    if (!booking) return;
    setIsSaving(true);
    try {
      await onUpdateBooking(booking.id, { status });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    setIsSaving(true);
    try {
      await onUpdateBooking(booking.id, {
        date: nextDate,
        timeSlot: nextTimeSlot,
        inspectorName: nextInspector,
        notes: nextNotes,
        status: nextDate !== booking.date && booking.status !== 'Completed' ? 'Rescheduled' : booking.status,
      });
      setRescheduling(false);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(booking)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        {booking && (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">{booking.homeownerName}</DialogTitle>
              <DialogDescription className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span className="font-medium text-[#111318]">
                  {formatShortDateLabel(booking.date, true)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{booking.timeSlot}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${BOOKING_STATUS_STYLES[booking.status].time}`}>
                  {booking.status}
                </span>
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-y border-[#EEF1F6] py-4 text-sm">
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[#64748B]">Scope of Inspection</p>
                  <p className="font-semibold text-[#111318]">{booking.inspectionType}</p>
                </div>
                <div className="space-y-1 sm:text-right">
                  <p className="text-[11px] font-medium text-[#64748B]">Estimated Roof Value</p>
                  <p className="font-display text-lg font-bold tracking-tight text-[#111318] tabular-nums">
                    {formatCurrency(booking.estimatedValue)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[#64748B]">Property Location</p>
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334155]">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                    {booking.address}, {booking.city}
                  </p>
                </div>
                <div className="space-y-1 sm:text-right">
                  <p className="text-[11px] font-medium text-[#64748B]">Assigned Inspector</p>
                  <p className="inline-flex items-center sm:justify-end gap-1.5 font-medium text-[#111318] text-xs">
                    <UserCheck className="h-3.5 w-3.5 text-[#64748B]" />
                    {booking.inspectorName}
                  </p>
                </div>
              </div>

              {booking.notes && !rescheduling && (
                <div className="rounded-2xl bg-[#F8FAFC] px-4 py-3 text-xs leading-relaxed text-[#475569]">
                  <span className="font-semibold text-[#111318]">Dispatch Notes: </span>
                  {booking.notes}
                </div>
              )}

              {rescheduling && (
                <form
                  onSubmit={handleSaveReschedule}
                  className="rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] p-4 space-y-3"
                >
                  <p className="text-xs font-semibold text-[#111318]">Edit Schedule &amp; Assignment</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="block space-y-1 text-[11px] font-medium text-[#64748B]">
                      <span>Date</span>
                      <input
                        type="date"
                        required
                        value={nextDate}
                        onChange={(e) => setNextDate(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#111318] focus:outline-none focus:border-[#94A3B8]"
                      />
                    </label>
                    <label className="block space-y-1 text-[11px] font-medium text-[#64748B]">
                      <span>Time Window</span>
                      <select
                        value={nextTimeSlot}
                        onChange={(e) => setNextTimeSlot(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318] focus:outline-none focus:border-[#94A3B8]"
                      >
                        {!TIME_WINDOWS.includes(nextTimeSlot) && (
                          <option value={nextTimeSlot}>{nextTimeSlot}</option>
                        )}
                        {TIME_WINDOWS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1 text-[11px] font-medium text-[#64748B]">
                      <span>Inspector</span>
                      <select
                        value={nextInspector}
                        onChange={(e) => setNextInspector(e.target.value)}
                        className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318] focus:outline-none focus:border-[#94A3B8]"
                      >
                        {team.map((m) => (
                          <option key={m.id} value={m.name}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1 text-[11px] font-medium text-[#64748B]">
                    <span>Dispatch Notes</span>
                    <input
                      value={nextNotes}
                      onChange={(e) => setNextNotes(e.target.value)}
                      placeholder="Gate code, carrier contact, roof pitch..."
                      className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs text-[#111318] focus:outline-none focus:border-[#94A3B8]"
                    />
                  </label>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setRescheduling(false)}
                      disabled={isSaving}
                    >
                      Cancel
                    </Button>
                    <Button size="sm" type="submit" disabled={isSaving}>
                      Save Changes
                    </Button>
                  </div>
                </form>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={onClose}>
                    Close
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRescheduling((v) => !v)}
                    disabled={isSaving}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Edit / Reschedule
                  </Button>
                  {onDeleteBooking && (
                    confirmDelete ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDelete(false)}
                          disabled={isSaving}
                        >
                          Keep
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={isSaving}
                          onClick={async () => {
                            setIsSaving(true);
                            try {
                              await onDeleteBooking(booking.id);
                              onClose();
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                        >
                          Confirm Delete
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => setConfirmDelete(true)}
                        className="text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {booking.status === 'Rescheduled' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isSaving}
                      onClick={() => handleStatusChange('Confirmed')}
                    >
                      Confirm Slot
                    </Button>
                  )}
                  {booking.status !== 'En Route' && booking.status !== 'Completed' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isSaving}
                      onClick={() => handleStatusChange('En Route')}
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Mark En Route
                    </Button>
                  )}
                  {booking.status !== 'Completed' && (
                    <Button
                      size="sm"
                      disabled={isSaving}
                      onClick={() => handleStatusChange('Completed')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Completed
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface DayAgendaModalProps {
  dateIso: string | null;
  dayBookings: BookingRecord[];
  onClose: () => void;
  onSelectBooking: (booking: BookingRecord) => void;
  onScheduleOnDate: (dateIso: string) => void;
}

export function DayAgendaModal({
  dateIso,
  dayBookings,
  onClose,
  onSelectBooking,
  onScheduleOnDate,
}: DayAgendaModalProps) {
  const totalDayValue = dayBookings.reduce((sum, b) => sum + b.estimatedValue, 0);

  return (
    <Dialog open={Boolean(dateIso)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        {dateIso && (
          <>
            <DialogHeader>
              <div className="flex items-baseline justify-between gap-4">
                <DialogTitle>{formatShortDateLabel(dateIso, true)}</DialogTitle>
                {dayBookings.length > 0 && (
                  <span className="font-mono text-xs font-semibold text-[#475569] tabular-nums">
                    {formatCurrency(totalDayValue)} booked
                  </span>
                )}
              </div>
              <DialogDescription>
                {dayBookings.length} appointment{dayBookings.length === 1 ? '' : 's'} scheduled for this date
              </DialogDescription>
            </DialogHeader>

            <div className="divide-y divide-[#EEF1F6] max-h-[55vh] overflow-y-auto roark-scroll">
              {dayBookings.map((b) => {
                const style = BOOKING_STATUS_STYLES[b.status];
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectBooking(b);
                    }}
                    className="w-full py-3.5 px-2 text-left transition-colors hover:bg-[#F8FAFC] rounded-xl flex items-start justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#111318] tabular-nums">
                          {b.timeSlot}
                        </span>
                        <span aria-hidden="true" className="text-[#CBD5E1]">
                          ·
                        </span>
                        <span className={`font-semibold ${style.time}`}>{b.status}</span>
                      </div>
                      <p className="font-display text-sm font-bold text-[#111318] truncate">
                        {b.homeownerName}
                      </p>
                      <p className="text-xs text-[#64748B] truncate">
                        {b.inspectionType} · {b.inspectorName} · {b.address}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-bold text-[#111318] tabular-nums">
                      {formatCurrency(b.estimatedValue)}
                    </span>
                  </button>
                );
              })}

              {dayBookings.length === 0 && (
                <div className="py-10 text-center space-y-2">
                  <CalendarIcon className="h-6 w-6 text-[#94A3B8] mx-auto" />
                  <p className="text-sm font-medium text-[#475569]">
                    No inspections scheduled on {formatShortDateLabel(dateIso, true)}.
                  </p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#EEF1F6]">
              <Button variant="secondary" size="sm" onClick={onClose}>
                Close
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const target = dateIso;
                  onClose();
                  onScheduleOnDate(target);
                }}
              >
                <Plus className="h-4 w-4" />
                Schedule on {formatShortDateLabel(dateIso)}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface ScheduleBookingModalProps {
  open: boolean;
  initialDate: string;
  initialTimeSlot?: string;
  team: TeamMember[];
  onOpenChange: (open: boolean) => void;
  onCreateBooking: (payload: Omit<BookingRecord, 'id' | 'status'>) => Promise<void>;
  onBookedSuccess: (date: string) => void;
}

export function ScheduleBookingModal({
  open,
  initialDate,
  initialTimeSlot,
  team,
  onOpenChange,
  onCreateBooking,
  onBookedSuccess,
}: ScheduleBookingModalProps) {
  const inspectors = team.filter((m) => m.role === 'Inspection' || m.role === 'Project Manager');

  const [form, setForm] = useState({
    homeownerName: '',
    address: '',
    city: 'Plano, TX',
    date: initialDate || '2026-12-15',
    timeSlot: initialTimeSlot || '10:00 AM - 11:00 AM',
    inspectorName: inspectors[0]?.name ?? 'Derek Cole',
    inspectionType: 'Hail Claim Audit' as BookingRecord['inspectionType'],
    estimatedValue: '26500',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setForm((prev) => ({
        ...prev,
        date: initialDate || prev.date,
        timeSlot: initialTimeSlot || prev.timeSlot,
      }));
    }
  }, [open, initialDate, initialTimeSlot]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.homeownerName.trim() || !form.address.trim()) return;
    setSubmitting(true);
    try {
      await onCreateBooking({
        homeownerName: form.homeownerName.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        date: form.date,
        timeSlot: form.timeSlot,
        inspectorName: form.inspectorName,
        inspectionType: form.inspectionType,
        estimatedValue: Number(form.estimatedValue) || 24000,
        notes: form.notes.trim(),
      });
      onBookedSuccess(form.date);
      setForm((prev) => ({ ...prev, homeownerName: '', address: '', notes: '' }));
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Schedule Roof Inspection</DialogTitle>
          <DialogDescription>
            Dispatch a field inspector and log the appointment directly onto the Roark calendar.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Homeowner / Property Name</span>
              <input
                required
                value={form.homeownerName}
                onChange={(e) => setForm({ ...form, homeownerName: e.target.value })}
                placeholder="e.g., Mason & Clara Ortiz"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>City</span>
              <input
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Property Address</span>
              <input
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="4120 Legacy Meadow Dr"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Inspection / Work Type</span>
              <select
                value={form.inspectionType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    inspectionType: e.target.value as BookingRecord['inspectionType'],
                  })
                }
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              >
                {INSPECTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Date</span>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] font-mono focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Time Window</span>
              <div className="relative">
                <Clock className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={form.timeSlot}
                  onChange={(e) => setForm({ ...form, timeSlot: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] pl-8 pr-2.5 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                />
              </div>
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Inspector</span>
              <select
                value={form.inspectorName}
                onChange={(e) => setForm({ ...form, inspectorName: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              >
                {team.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name} ({m.role})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Estimated Roof Value ($)</span>
              <input
                type="number"
                min={1000}
                step={500}
                value={form.estimatedValue}
                onChange={(e) => setForm({ ...form, estimatedValue: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] font-mono focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              />
            </label>
            <label className="sm:col-span-2 block space-y-1 text-xs font-medium text-[#475569]">
              <span>Dispatch Notes</span>
              <input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Gate code, carrier, or shingle pitch notes"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 text-sm text-[#111318] focus:bg-white focus:border-[#94A3B8] focus:outline-none"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Scheduling...' : 'Confirm Booking'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
