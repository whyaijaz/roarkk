import React, { useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  ArrowRight,
  CalendarPlus,
  MapPin,
  Pencil,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  type BookingRecord,
  type Lead,
  type LeadSource,
  type PipelineStage,
  type TeamMember,
} from '../types/roark';
import { formatCurrency, groupLeadsByStage } from '../utils/metrics';
import { LeadAvatar } from '../components/ui/RoarkBrand';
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
import { INSPECTION_TYPES } from '../components/bookings/BookingModals';

interface PipelinePageProps {
  leads: Lead[];
  team?: TeamMember[];
  focusedLeadId?: string | null;
  onClearFocusedLead?: () => void;
  onMoveLeadStage: (leadId: string, stage: PipelineStage) => Promise<void>;
  onCreateLead: (
    payload: Omit<Lead, 'id' | 'createdAt' | 'lastTouch' | 'speedToLeadSeconds' | 'avatarColor'>,
  ) => Promise<void>;
  onUpdateLead?: (
    leadId: string,
    updates: Partial<
      Pick<
        Lead,
        | 'name'
        | 'phone'
        | 'email'
        | 'address'
        | 'city'
        | 'jobValue'
        | 'roarkScore'
        | 'stage'
        | 'source'
        | 'roofSummary'
        | 'insuranceCarrier'
        | 'assignedRep'
      >
    >,
  ) => Promise<void>;
  onDeleteLead?: (leadId: string) => Promise<void>;
  onConvertToBooking?: (
    leadId: string,
    payload: {
      date: string;
      timeSlot: string;
      inspectorName: string;
      inspectionType: BookingRecord['inspectionType'];
      notes?: string;
    },
  ) => Promise<void>;
}

const STAGE_ACCENTS: Record<PipelineStage, string> = {
  New: '#64748B',
  'AI Outbound': '#7C3AED',
  Interested: '#0EA5E9',
  Booked: '#2563EB',
  Inspection: '#D97706',
  'Estimate Sent': '#4F46E5',
  Closed: '#16A34A',
};

const STAGE_WEIGHTS: Record<PipelineStage, number> = {
  New: 0.15,
  'AI Outbound': 0.25,
  Interested: 0.4,
  Booked: 0.55,
  Inspection: 0.7,
  'Estimate Sent': 0.85,
  Closed: 1.0,
};

function RoarkScoreBadge({ score }: { score: number }) {
  const tone =
    score >= 90
      ? 'bg-[#E8F5EE] text-[#15803D]'
      : score >= 75
        ? 'bg-[#EBF3FC] text-[#1D4ED8]'
        : 'bg-[#FAF4E1] text-[#A16207]';

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${tone}`}
      title="Roark Score: likelihood to close"
    >
      {score}
    </span>
  );
}

function DraggableLeadCard({
  lead,
  nextStage,
  onSelect,
  onQuickAdvance,
}: {
  lead: Lead;
  nextStage: PipelineStage | null;
  onSelect: (lead: Lead) => void;
  onQuickAdvance: (leadId: string, stage: PipelineStage) => Promise<void>;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
    data: { lead },
  });

  const style = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      role="article"
      aria-label={`${lead.name} pipeline card`}
      className={`group rounded-[20px] roark-card-rim roark-card-rim-interactive p-3.5 cursor-grab active:cursor-grabbing ${
        isDragging ? 'opacity-35' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <LeadAvatar name={lead.name} color={lead.avatarColor} />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(lead);
              }}
              className="text-left text-[13px] font-semibold text-[#111318] hover:text-[#2563EB] truncate block w-full cursor-pointer"
            >
              {lead.name}
            </button>
            <p className="text-[11px] text-[#64748B] truncate flex items-center gap-1">
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">{lead.address}</span>
            </p>
          </div>
        </div>
        <RoarkScoreBadge score={lead.roarkScore} />
      </div>

      <p className="mt-2.5 text-[11px] leading-relaxed text-[#475569] line-clamp-2">
        {lead.roofSummary}
      </p>

      <p className="mt-2 text-[10px] font-medium text-[#94A3B8] truncate">
        {lead.insuranceCarrier} · {lead.source}
      </p>

      <div className="mt-2.5 pt-2.5 border-t border-[#F3F5F8] flex items-center justify-between gap-2">
        <span className="font-mono text-[13px] font-bold text-[#111318] tabular-nums">
          {formatCurrency(lead.jobValue)}
        </span>
        {nextStage ? (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onQuickAdvance(lead.id, nextStage);
            }}
            aria-label={`Advance ${lead.name} to ${nextStage}`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-[#475569] bg-[#F4F6FA] opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[#141518] hover:text-white transition-all cursor-pointer"
          >
            <span>{nextStage}</span>
            <ArrowRight className="h-2.5 w-2.5" />
          </button>
        ) : (
          <span className="text-[11px] text-[#16A34A] font-semibold">Won</span>
        )}
      </div>
    </div>
  );
}

function KanbanColumn({
  stage,
  stageIndex,
  leads,
  totalValue,
  onSelectLead,
  onQuickAdvance,
}: {
  stage: PipelineStage;
  stageIndex: number;
  leads: Lead[];
  totalValue: number;
  onSelectLead: (lead: Lead) => void;
  onQuickAdvance: (leadId: string, stage: PipelineStage) => Promise<void>;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: stage,
  });

  const nextStage =
    stageIndex < PIPELINE_STAGES.length - 1 ? PIPELINE_STAGES[stageIndex + 1] : null;

  return (
    <div
      ref={setNodeRef}
      data-testid={`kanban-col-${stage}`}
      className={`w-[292px] shrink-0 rounded-[24px] p-3 flex flex-col transition-all border ${
        isOver
          ? 'bg-[#EBF3FC]/90 border-[#93C5FD] ring-2 ring-[#3B82F6]/25'
          : 'bg-[#F6F8FB]/90 border-[#E7EBF2]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]'
      }`}
    >
      {/* Top Stage Accent Hairline */}
      <div
        style={{ backgroundColor: STAGE_ACCENTS[stage] }}
        className="h-[3px] w-10 rounded-full mb-2.5 ml-1.5 opacity-85"
      />

      {/* Column Header */}
      <div className="flex items-center justify-between gap-2 px-1.5 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="font-display text-[13px] font-semibold text-[#111318] truncate">
            {stage}
          </h3>
          <span className="font-mono text-[11px] font-semibold text-[#64748B] tabular-nums">
            {leads.length}
          </span>
        </div>
        <span className="font-mono text-xs font-semibold text-[#475569] tabular-nums">
          {formatCurrency(totalValue)}
        </span>
      </div>

      {/* Cards Stack */}
      <div className="space-y-2.5 min-h-[420px]">
        {leads.map((lead) => (
          <DraggableLeadCard
            key={lead.id}
            lead={lead}
            nextStage={nextStage}
            onSelect={onSelectLead}
            onQuickAdvance={onQuickAdvance}
          />
        ))}
        {leads.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#DCE1EA] py-10 px-4 text-center text-xs text-[#94A3B8]">
            Drop a lead into {stage}
          </div>
        )}
      </div>
    </div>
  );
}

export function PipelinePage({
  leads,
  team = [],
  focusedLeadId,
  onClearFocusedLead,
  onMoveLeadStage,
  onCreateLead,
  onUpdateLead,
  onDeleteLead,
  onConvertToBooking,
}: PipelinePageProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'All' | LeadSource>('All');
  const [activeDragLead, setActiveDragLead] = useState<Lead | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [newLeadOpen, setNewLeadOpen] = useState(false);

  const selectedLead = useMemo(
    () => leads.find((l) => l.id === selectedLeadId) ?? null,
    [leads, selectedLeadId],
  );

  const [leadModalPanel, setLeadModalPanel] = useState<'overview' | 'edit' | 'book'>('overview');
  const [confirmDeleteLead, setConfirmDeleteLead] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    address: '',
    city: '',
    jobValue: '',
    roarkScore: '',
    insuranceCarrier: '',
    assignedRep: '',
    roofSummary: '',
  });
  const [bookingForm, setBookingForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    timeSlot: '10:00 AM - 11:00 AM',
    inspectorName: team[0]?.name ?? 'Assigned Inspector',
    inspectionType: 'Hail Claim Audit' as BookingRecord['inspectionType'],
    notes: '',
  });

  useEffect(() => {
    if (focusedLeadId) {
      setSelectedLeadId(focusedLeadId);
      setLeadModalPanel('overview');
      setConfirmDeleteLead(false);
      onClearFocusedLead?.();
    }
  }, [focusedLeadId, onClearFocusedLead]);

  useEffect(() => {
    if (selectedLead) {
      setEditForm({
        name: selectedLead.name,
        address: selectedLead.address,
        city: selectedLead.city,
        jobValue: String(selectedLead.jobValue),
        roarkScore: String(selectedLead.roarkScore),
        insuranceCarrier: selectedLead.insuranceCarrier,
        assignedRep: selectedLead.assignedRep,
        roofSummary: selectedLead.roofSummary,
      });
      setBookingForm((prev) => ({
        ...prev,
        inspectorName: selectedLead.assignedRep || team[0]?.name || 'Assigned Inspector',
        notes: selectedLead.roofSummary,
      }));
    }
  }, [selectedLead, team]);

  const [form, setForm] = useState<{
    name: string;
    address: string;
    city: string;
    phone: string;
    email: string;
    jobValue: string;
    roarkScore: string;
    stage: PipelineStage;
    source: LeadSource;
    roofSummary: string;
    insuranceCarrier: string;
    assignedRep: string;
  }>({
    name: '',
    address: '',
    city: 'Plano, TX',
    phone: '(972) 555-0194',
    email: 'homeowner@example.com',
    jobValue: '28400',
    roarkScore: '89',
    stage: 'New',
    source: 'Storm Reactivation',
    roofSummary: 'Hail damage, 14-year-old shingle, insurance claim',
    insuranceCarrier: 'State Farm',
    assignedRep: 'Derek Cole',
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (sourceFilter !== 'All' && lead.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.address.toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.roofSummary.toLowerCase().includes(q)
      );
    });
  }, [leads, search, sourceFilter]);

  const grouped = useMemo(
    () => groupLeadsByStage(filteredLeads, PIPELINE_STAGES),
    [filteredLeads],
  );

  const totalPipelineValue = filteredLeads.reduce((sum, l) => sum + l.jobValue, 0);
  const weightedForecast = Math.round(
    filteredLeads.reduce((sum, l) => sum + l.jobValue * (STAGE_WEIGHTS[l.stage] ?? 0.5), 0),
  );
  const avgDealSize =
    filteredLeads.length > 0 ? Math.round(totalPipelineValue / filteredLeads.length) : 0;
  const avgScore =
    filteredLeads.length > 0
      ? Math.round(filteredLeads.reduce((sum, l) => sum + l.roarkScore, 0) / filteredLeads.length)
      : 0;

  function handleDragStart(event: DragStartEvent) {
    const lead = leads.find((l) => l.id === String(event.active.id));
    setActiveDragLead(lead ?? null);
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveDragLead(null);
    const { active, over } = event;
    if (!over) return;
    const leadId = String(active.id);
    const targetStage = String(over.id) as PipelineStage;
    if (!PIPELINE_STAGES.includes(targetStage)) return;
    const current = leads.find((l) => l.id === leadId);
    if (!current || current.stage === targetStage) return;
    await onMoveLeadStage(leadId, targetStage);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.address.trim()) return;
    await onCreateLead({
      name: form.name.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      jobValue: Number(form.jobValue) || 24000,
      roarkScore: Math.min(100, Math.max(1, Number(form.roarkScore) || 85)),
      stage: form.stage,
      source: form.source,
      roofSummary: form.roofSummary.trim(),
      insuranceCarrier: form.insuranceCarrier.trim(),
      assignedRep: form.assignedRep,
    });
    setForm((prev) => ({ ...prev, name: '', address: '' }));
    setNewLeadOpen(false);
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search leads, addresses, hail claims..."
              className="h-10 w-68 max-w-full rounded-2xl border border-[#E5E9F0] bg-[#F8FAFC] pl-10 pr-4 text-sm text-[#111318] placeholder:text-[#94A3B8] shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
            />
          </div>

          <Select
            value={sourceFilter}
            onValueChange={(v) => setSourceFilter(v as 'All' | LeadSource)}
          >
            <SelectTrigger aria-label="Filter by lead source" className="w-48">
              <SelectValue placeholder="All Sources" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Sources</SelectItem>
              <SelectItem value="Storm Reactivation">Storm Reactivation</SelectItem>
              <SelectItem value="Hail Outbound">Hail Outbound</SelectItem>
              <SelectItem value="Aged CRM">Aged CRM</SelectItem>
              <SelectItem value="Insurance Claim">Insurance Claim</SelectItem>
              <SelectItem value="Missed Call AI">Missed Call AI</SelectItem>
              <SelectItem value="Commercial TPO">Commercial TPO</SelectItem>
              <SelectItem value="Google LSA">Google LSA</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button onClick={() => setNewLeadOpen(true)}>
          <Plus className="h-4 w-4" />
          New Lead
        </Button>
      </div>

      {/* Pipeline Intelligence Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#EAECEF]/80 rounded-[22px] roark-card-rim">
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#64748B]">Total Pipeline</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#111318] tabular-nums">
            {formatCurrency(totalPipelineValue)}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#64748B]">Weighted Forecast</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#2563EB] tabular-nums">
            {formatCurrency(weightedForecast)}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#64748B]">Avg Roof Value</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#111318] tabular-nums">
            {formatCurrency(avgDealSize)}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-[#64748B]">Avg Roark Score</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#16A34A] tabular-nums">
            {avgScore} / 100
          </p>
        </div>
      </div>

      {/* Horizontal Scrolling Kanban Board */}
      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="overflow-x-auto pb-4 roark-scroll">
          <div className="flex items-start gap-3.5 min-w-max">
            {PIPELINE_STAGES.map((stage, idx) => (
              <KanbanColumn
                key={stage}
                stage={stage}
                stageIndex={idx}
                leads={grouped[stage].items}
                totalValue={grouped[stage].totalValue}
                onSelectLead={(lead) => {
                  setSelectedLeadId(lead.id);
                  setLeadModalPanel('overview');
                  setConfirmDeleteLead(false);
                }}
                onQuickAdvance={onMoveLeadStage}
              />
            ))}
          </div>
        </div>

        <DragOverlay>
          {activeDragLead ? (
            <div className="w-[274px] rounded-[18px] border border-[#3B82F6]/40 bg-white p-3.5 shadow-2xl rotate-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#111318] truncate">
                  {activeDragLead.name}
                </p>
                <RoarkScoreBadge score={activeDragLead.roarkScore} />
              </div>
              <p className="mt-1 text-xs text-[#64748B] truncate">
                {activeDragLead.address}
              </p>
              <p className="mt-2 font-mono text-sm font-bold text-[#111318] tabular-nums">
                {formatCurrency(activeDragLead.jobValue)}
              </p>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Lead Intelligence Modal */}
      <Dialog
        open={!!selectedLead}
        onOpenChange={(o) => {
          if (!o) {
            setSelectedLeadId(null);
            setLeadModalPanel('overview');
            setConfirmDeleteLead(false);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          {selectedLead && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <LeadAvatar name={selectedLead.name} color={selectedLead.avatarColor} />
                  <div>
                    <DialogTitle>{selectedLead.name}</DialogTitle>
                    <DialogDescription>
                      {selectedLead.address}, {selectedLead.city}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-3 gap-3 rounded-2xl bg-[#F8FAFC] p-4 border border-[#EAECEF]">
                  <div>
                    <p className="text-[11px] text-[#64748B]">Job Value</p>
                    <p className="font-mono text-base font-bold text-[#111318] tabular-nums mt-0.5">
                      {formatCurrency(selectedLead.jobValue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#64748B]">Roark Score</p>
                    <p className="font-mono text-base font-bold text-[#2563EB] tabular-nums mt-0.5">
                      {selectedLead.roarkScore} / 100
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#64748B]">Speed-to-Lead</p>
                    <p className="font-mono text-base font-bold text-[#16A34A] tabular-nums mt-0.5">
                      {selectedLead.speedToLeadSeconds}s
                    </p>
                  </div>
                </div>

                {leadModalPanel === 'overview' && (
                  <>
                    <div className="rounded-2xl border border-[#EAECEF] p-4 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111318]">
                        <Sparkles className="h-3.5 w-3.5 text-[#3B82F6]" />
                        Roark Damage &amp; Claim Summary
                      </div>
                      <p className="text-xs leading-relaxed text-[#475569]">
                        {selectedLead.roofSummary}
                      </p>
                      <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-[#64748B]">
                        <span>Carrier: <strong className="text-[#111318]">{selectedLead.insuranceCarrier}</strong></span>
                        <span>Source: <strong className="text-[#111318]">{selectedLead.source}</strong></span>
                        <span>Rep: <strong className="text-[#111318]">{selectedLead.assignedRep}</strong></span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#111318] flex items-center gap-1.5">
                        <Shield className="h-3.5 w-3.5 text-[#64748B]" />
                        Move Pipeline Stage
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {PIPELINE_STAGES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              await onMoveLeadStage(selectedLead.id, st);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                              selectedLead.stage === st
                                ? 'bg-[#141518] text-white'
                                : 'bg-[#F4F6FA] text-[#475569] hover:bg-[#EAECEF] hover:text-[#111318]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {leadModalPanel === 'edit' && onUpdateLead && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setModalBusy(true);
                      try {
                        await onUpdateLead(selectedLead.id, {
                          name: editForm.name.trim(),
                          address: editForm.address.trim(),
                          city: editForm.city.trim(),
                          jobValue: Number(editForm.jobValue) || selectedLead.jobValue,
                          roarkScore: Math.min(
                            100,
                            Math.max(1, Number(editForm.roarkScore) || selectedLead.roarkScore),
                          ),
                          insuranceCarrier: editForm.insuranceCarrier.trim(),
                          assignedRep: editForm.assignedRep.trim(),
                          roofSummary: editForm.roofSummary.trim(),
                        });
                        setLeadModalPanel('overview');
                      } finally {
                        setModalBusy(false);
                      }
                    }}
                    className="rounded-2xl border border-[#EAECEF] bg-[#FAFBFD] p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Homeowner</span>
                        <input
                          required
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>City</span>
                        <input
                          required
                          value={editForm.city}
                          onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                      <span>Address</span>
                      <input
                        required
                        value={editForm.address}
                        onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                      />
                    </label>
                    <div className="grid grid-cols-3 gap-2.5">
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Value ($)</span>
                        <input
                          type="number"
                          value={editForm.jobValue}
                          onChange={(e) => setEditForm({ ...editForm, jobValue: e.target.value })}
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Score</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={editForm.roarkScore}
                          onChange={(e) => setEditForm({ ...editForm, roarkScore: e.target.value })}
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Carrier</span>
                        <input
                          value={editForm.insuranceCarrier}
                          onChange={(e) =>
                            setEditForm({ ...editForm, insuranceCarrier: e.target.value })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                      <span>Roof &amp; Claim Summary</span>
                      <input
                        value={editForm.roofSummary}
                        onChange={(e) => setEditForm({ ...editForm, roofSummary: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                      />
                    </label>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setLeadModalPanel('overview')}
                        disabled={modalBusy}
                      >
                        Cancel
                      </Button>
                      <Button size="sm" type="submit" disabled={modalBusy}>
                        Save Lead
                      </Button>
                    </div>
                  </form>
                )}

                {leadModalPanel === 'book' && onConvertToBooking && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setModalBusy(true);
                      try {
                        await onConvertToBooking(selectedLead.id, {
                          date: bookingForm.date,
                          timeSlot: bookingForm.timeSlot,
                          inspectorName: bookingForm.inspectorName,
                          inspectionType: bookingForm.inspectionType,
                          notes: bookingForm.notes,
                        });
                        setLeadModalPanel('overview');
                        setSelectedLeadId(null);
                      } finally {
                        setModalBusy(false);
                      }
                    }}
                    className="rounded-2xl border border-[#EAECEF] bg-[#FAFBFD] p-4 space-y-3"
                  >
                    <p className="text-xs font-semibold text-[#111318]">
                      Convert Opportunity to Field Inspection
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Inspection Date</span>
                        <input
                          type="date"
                          required
                          value={bookingForm.date}
                          onChange={(e) => setBookingForm({ ...bookingForm, date: e.target.value })}
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#111318]"
                        />
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Time Window</span>
                        <input
                          required
                          value={bookingForm.timeSlot}
                          onChange={(e) =>
                            setBookingForm({ ...bookingForm, timeSlot: e.target.value })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Inspector</span>
                        {team.length > 0 ? (
                          <select
                            value={bookingForm.inspectorName}
                            onChange={(e) =>
                              setBookingForm({ ...bookingForm, inspectorName: e.target.value })
                            }
                            className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                          >
                            {team.map((m) => (
                              <option key={m.id} value={m.name}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={bookingForm.inspectorName}
                            onChange={(e) =>
                              setBookingForm({ ...bookingForm, inspectorName: e.target.value })
                            }
                            className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                          />
                        )}
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-[#475569]">
                        <span>Inspection Type</span>
                        <select
                          value={bookingForm.inspectionType}
                          onChange={(e) =>
                            setBookingForm({
                              ...bookingForm,
                              inspectionType: e.target.value as BookingRecord['inspectionType'],
                            })
                          }
                          className="h-9 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#111318]"
                        >
                          {INSPECTION_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setLeadModalPanel('overview')}
                        disabled={modalBusy}
                      >
                        Cancel
                      </Button>
                      <Button size="sm" type="submit" disabled={modalBusy}>
                        Confirm Inspection
                      </Button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EEF1F6]">
                  <div className="flex items-center gap-2">
                    {onUpdateLead && (
                      <Button
                        size="sm"
                        variant={leadModalPanel === 'edit' ? 'primary' : 'secondary'}
                        onClick={() =>
                          setLeadModalPanel((prev) => (prev === 'edit' ? 'overview' : 'edit'))
                        }
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Lead
                      </Button>
                    )}
                    {onConvertToBooking && (
                      <Button
                        size="sm"
                        variant={leadModalPanel === 'book' ? 'primary' : 'secondary'}
                        onClick={() =>
                          setLeadModalPanel((prev) => (prev === 'book' ? 'overview' : 'book'))
                        }
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        Book Inspection
                      </Button>
                    )}
                  </div>

                  {onDeleteLead && (
                    confirmDeleteLead ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteLead(false)}
                          disabled={modalBusy}
                        >
                          Keep
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={modalBusy}
                          onClick={async () => {
                            setModalBusy(true);
                            try {
                              await onDeleteLead(selectedLead.id);
                              setSelectedLeadId(null);
                              setConfirmDeleteLead(false);
                            } finally {
                              setModalBusy(false);
                            }
                          }}
                        >
                          Confirm Delete
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmDeleteLead(true)}
                        className="text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    )
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* New Lead Modal */}
      <Dialog open={newLeadOpen} onOpenChange={setNewLeadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Roofing Pipeline Lead</DialogTitle>
            <DialogDescription>
              Create a tracked roofing opportunity in the CRM and sync AI follow-up.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Homeowner / Account</span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Claire & Nathan Scott"
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>City</span>
                <input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Street Address</span>
              <input
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="7104 Windrose Ave"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Job Value ($)</span>
                <input
                  type="number"
                  value={form.jobValue}
                  onChange={(e) => setForm({ ...form, jobValue: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318] font-mono"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Roark Score</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.roarkScore}
                  onChange={(e) => setForm({ ...form, roarkScore: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318] font-mono"
                />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Initial Stage</span>
                <select
                  value={form.stage}
                  onChange={(e) => setForm({ ...form, stage: e.target.value as PipelineStage })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm text-[#111318]"
                >
                  {PIPELINE_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Roof &amp; Claim Notes</span>
              <input
                value={form.roofSummary}
                onChange={(e) => setForm({ ...form, roofSummary: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setNewLeadOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Add to Pipeline</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
