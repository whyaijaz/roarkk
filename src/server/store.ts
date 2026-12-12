import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { INITIAL_ROARK_DATA } from '../data/seed.ts';
import type {
  ActivityEvent,
  BillingState,
  BookingRecord,
  ClientRecord,
  IntegrationItem,
  Lead,
  PipelineStage,
  RevenueLedgerRow,
  RoarkDatabaseState,
  TeamMember,
  UniboxMessage,
  UserProfile,
} from '../types/roark.ts';

const DB_FILE_PATH = path.resolve(process.cwd(), '.roark-db.json');

function getSupabaseClient(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL'];
  const key =
    process.env['SUPABASE_SERVICE_ROLE_KEY'] || process.env['SUPABASE_ANON_KEY'];
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function cloneSeed(): RoarkDatabaseState {
  return JSON.parse(JSON.stringify(INITIAL_ROARK_DATA)) as RoarkDatabaseState;
}

async function readLocalDb(): Promise<RoarkDatabaseState> {
  try {
    const raw = await fs.readFile(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as RoarkDatabaseState;
    return parsed;
  } catch {
    const seeded = cloneSeed();
    await writeLocalDb(seeded);
    return seeded;
  }
}

async function writeLocalDb(data: RoarkDatabaseState): Promise<void> {
  await fs.writeFile(DB_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

export async function getBootstrapState(): Promise<RoarkDatabaseState> {
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const [
        leadsRes,
        clientsRes,
        bookingsRes,
        ledgerRes,
        threadsRes,
        activitiesRes,
        dailyRes,
        teamRes,
        integrationsRes,
        settingsRes,
      ] = await Promise.all([
        supabase.from('leads').select('*').order('created_at', { ascending: false }),
        supabase.from('clients').select('*'),
        supabase.from('bookings').select('*').order('date', { ascending: true }),
        supabase.from('revenue_ledger').select('*').order('booked_date', { ascending: false }),
        supabase.from('unibox_threads').select('*'),
        supabase.from('activity_events').select('*').order('created_at', { ascending: false }).limit(25),
        supabase.from('daily_metrics').select('*').order('date', { ascending: true }),
        supabase.from('team_members').select('*'),
        supabase.from('integrations').select('*'),
        supabase.from('workspace_settings').select('*').eq('id', 'default').maybeSingle(),
      ]);

      if (!leadsRes.error && leadsRes.data && leadsRes.data.length > 0) {
        return {
          storageMode: 'supabase',
          leads: leadsRes.data.map((r: Record<string, unknown>) => ({
            id: String(r.id),
            name: String(r.name),
            phone: String(r.phone),
            email: String(r.email),
            address: String(r.address),
            city: String(r.city),
            jobValue: Number(r.job_value ?? 0),
            roarkScore: Number(r.roark_score ?? 75),
            stage: r.stage as PipelineStage,
            source: r.source as Lead['source'],
            roofSummary: String(r.roof_summary ?? ''),
            insuranceCarrier: String(r.insurance_carrier ?? ''),
            speedToLeadSeconds: Number(r.speed_to_lead_seconds ?? 12),
            assignedRep: String(r.assigned_rep ?? 'Derek Cole'),
            avatarColor: String(r.avatar_color ?? '#3B82F6'),
            lastTouch: String(r.last_touch ?? 'Just now'),
            createdAt: String(r.created_at ?? new Date().toISOString()),
          })),
          clients: (clientsRes.data ?? []).map((c: Record<string, unknown>) => ({
            id: String(c.id),
            name: String(c.name),
            propertyAddress: String(c.property_address),
            city: String(c.city),
            phone: String(c.phone),
            email: String(c.email),
            roofType: String(c.roof_type),
            roofAgeYears: Number(c.roof_age_years ?? 10),
            squareFootage: Number(c.square_footage ?? 2500),
            lifetimeValue: Number(c.lifetime_value ?? 0),
            claimStatus: c.claim_status as ClientRecord['claimStatus'],
            carrier: String(c.carrier ?? ''),
            lastServiceDate: String(c.last_service_date ?? ''),
          })),
          bookings: (bookingsRes.data ?? []).map((b: Record<string, unknown>) => ({
            id: String(b.id),
            leadId: b.lead_id ? String(b.lead_id) : undefined,
            homeownerName: String(b.homeowner_name),
            address: String(b.address),
            city: String(b.city),
            date: String(b.date),
            timeSlot: String(b.time_slot),
            inspectorName: String(b.inspector_name),
            inspectionType: b.inspection_type as BookingRecord['inspectionType'],
            estimatedValue: Number(b.estimated_value ?? 0),
            status: b.status as BookingRecord['status'],
            notes: String(b.notes ?? ''),
          })),
          ledger: (ledgerRes.data ?? []).map((l: Record<string, unknown>) => ({
            id: String(l.id),
            leadId: l.lead_id ? String(l.lead_id) : undefined,
            leadName: String(l.lead_name),
            city: String(l.city),
            originalStatus: String(l.original_status),
            aiCallDate: String(l.ai_call_date),
            bookedDate: String(l.booked_date),
            jobValue: Number(l.job_value ?? 0),
            roarkFee: Number(l.roark_fee ?? 0),
            status: l.status as RevenueLedgerRow['status'],
            leadSource: l.lead_source as RevenueLedgerRow['leadSource'],
            roofNotes: String(l.roof_notes ?? ''),
            isFeaturedRoi: Boolean(l.is_featured_roi),
          })),
          threads: (threadsRes.data ?? []).map((t: Record<string, unknown>) => ({
            id: String(t.id),
            leadName: String(t.lead_name),
            address: String(t.address),
            city: String(t.city),
            stage: t.stage as PipelineStage,
            roarkScore: Number(t.roark_score ?? 80),
            jobValue: Number(t.job_value ?? 0),
            channel: t.channel as UniboxMessage['channel'],
            unread: Boolean(t.unread),
            aiSummary: String(t.ai_summary ?? ''),
            updatedAt: String(t.updated_at ?? ''),
            messages: (t.messages as UniboxMessage[]) ?? [],
          })),
          activities: (activitiesRes.data ?? []).map((a: Record<string, unknown>) => ({
            id: String(a.id),
            message: String(a.message),
            city: String(a.city),
            category: a.category as ActivityEvent['category'],
            timestampLabel: String(a.timestamp_label),
            createdAt: String(a.created_at),
            valueDelta: a.value_delta ? Number(a.value_delta) : undefined,
          })),
          dailyMetrics: (dailyRes.data ?? []).map((d: Record<string, unknown>) => ({
            date: String(d.date),
            day: String(d.day),
            currentMonth: Number(d.current_month ?? 0),
            lastMonth: Number(d.last_month ?? 0),
            leadsHandled: Number(d.leads_handled ?? 0),
            inspectionsBooked: Number(d.inspections_booked ?? 0),
          })),
          team: (teamRes.data ?? []).map((m: Record<string, unknown>) => ({
            id: String(m.id),
            name: String(m.name),
            email: String(m.email),
            role: m.role as TeamMember['role'],
            territory: String(m.territory),
            activeJobs: Number(m.active_jobs ?? 0),
            closeRate: Number(m.close_rate ?? 0),
            status: m.status as TeamMember['status'],
          })),
          integrations: (integrationsRes.data ?? []).map((i: Record<string, unknown>) => ({
            id: String(i.id),
            name: String(i.name),
            category: String(i.category),
            description: String(i.description),
            connected: Boolean(i.connected),
            lastSync: String(i.last_sync),
            syncedRecords: Number(i.synced_records ?? 0),
            webhookUrl: String(i.webhook_url ?? ''),
          })),
          profile: (settingsRes.data?.profile as UserProfile) ?? INITIAL_ROARK_DATA.profile,
          billing: (settingsRes.data?.billing as BillingState) ?? INITIAL_ROARK_DATA.billing,
        };
      }
    } catch (err) {
      console.error('Supabase read fallback to persistent local store:', err);
    }
  }

  return readLocalDb();
}

export async function createLead(
  input: Omit<Lead, 'id' | 'createdAt' | 'lastTouch'>,
): Promise<{ lead: Lead; state: RoarkDatabaseState }> {
  const db = await readLocalDb();
  const lead: Lead = {
    ...input,
    id: `lead-${Date.now()}`,
    lastTouch: 'Just now',
    createdAt: new Date().toISOString(),
  };
  db.leads.unshift(lead);
  db.activities.unshift({
    id: `act-${Date.now()}`,
    message: `AI captured new lead ${lead.name} in ${lead.city.split(',')[0]}`,
    city: lead.city.split(',')[0],
    category: 'call',
    timestampLabel: 'Just now',
    createdAt: new Date().toISOString(),
    valueDelta: lead.jobValue,
  });
  db.activities = db.activities.slice(0, 20);

  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.from('leads').insert({
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      address: lead.address,
      city: lead.city,
      job_value: lead.jobValue,
      roark_score: lead.roarkScore,
      stage: lead.stage,
      source: lead.source,
      roof_summary: lead.roofSummary,
      insurance_carrier: lead.insuranceCarrier,
      speed_to_lead_seconds: lead.speedToLeadSeconds,
      assigned_rep: lead.assignedRep,
      avatar_color: lead.avatarColor,
      last_touch: lead.lastTouch,
      created_at: lead.createdAt,
    });
  }

  await writeLocalDb(db);
  return { lead, state: db };
}

export async function updateLeadStage(
  leadId: string,
  nextStage: PipelineStage,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) {
    throw new Error('Lead not found');
  }
  const previousStage = lead.stage;
  lead.stage = nextStage;
  lead.lastTouch = 'Just now';

  if (nextStage === 'Closed' && lead.roarkScore < 95) {
    lead.roarkScore = 97;
  }

  const shouldSyncLedger = ['Booked', 'Estimate Sent', 'Closed'].includes(nextStage);
  if (shouldSyncLedger) {
    const ledgerStatus =
      nextStage === 'Closed'
        ? 'Closed Won'
        : nextStage === 'Estimate Sent'
          ? 'Estimate Sent'
          : 'Inspection Booked';

    const existingRow = db.ledger.find((r) => r.leadId === lead.id);
    if (existingRow) {
      existingRow.status = ledgerStatus;
      existingRow.jobValue = lead.jobValue;
    } else {
      const fee = Math.max(299, Math.round(lead.jobValue * 0.02));
      const newLedgerRow: RevenueLedgerRow = {
        id: `led-${Date.now()}`,
        leadId: lead.id,
        leadName: lead.name,
        city: lead.city,
        originalStatus: 'Pipeline Active',
        aiCallDate: '2026-12-12',
        bookedDate: '2026-12-12',
        jobValue: lead.jobValue,
        roarkFee: fee,
        status: ledgerStatus,
        leadSource: lead.source,
        roofNotes: lead.roofSummary,
      };
      db.ledger.unshift(newLedgerRow);

      const todayBucket = db.dailyMetrics[db.dailyMetrics.length - 1];
      if (todayBucket) {
        todayBucket.currentMonth += lead.jobValue;
        todayBucket.inspectionsBooked += 1;
      }
    }
  }

  if (previousStage !== nextStage) {
    const cityShort = lead.city.split(',')[0];
    db.activities.unshift({
      id: `act-${Date.now()}`,
      message:
        nextStage === 'Closed'
          ? `${lead.name} closed at $${lead.jobValue.toLocaleString()} in ${cityShort}`
          : `Moved ${lead.name} (${cityShort}) to ${nextStage}`,
      city: cityShort,
      category: nextStage === 'Closed' ? 'closed' : nextStage === 'Booked' ? 'booked' : 'estimate',
      timestampLabel: 'Just now',
      createdAt: new Date().toISOString(),
      valueDelta: nextStage === 'Closed' ? lead.jobValue : undefined,
    });
    db.activities = db.activities.slice(0, 20);
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase
      .from('leads')
      .update({ stage: lead.stage, roark_score: lead.roarkScore, last_touch: lead.lastTouch })
      .eq('id', lead.id);
  }

  await writeLocalDb(db);
  return db;
}

export async function createClientRecord(
  input: Omit<ClientRecord, 'id'>,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const client: ClientRecord = { ...input, id: `cli-${Date.now()}` };
  db.clients.unshift(client);
  await writeLocalDb(db);
  return db;
}

export async function createBooking(
  input: Omit<BookingRecord, 'id'>,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const booking: BookingRecord = { ...input, id: `bk-${Date.now()}` };
  db.bookings.unshift(booking);
  db.activities.unshift({
    id: `act-${Date.now()}`,
    message: `Inspection booked for ${booking.homeownerName} in ${booking.city.split(',')[0]}`,
    city: booking.city.split(',')[0],
    category: 'booked',
    timestampLabel: 'Just now',
    createdAt: new Date().toISOString(),
    valueDelta: booking.estimatedValue,
  });
  db.activities = db.activities.slice(0, 20);
  await writeLocalDb(db);
  return db;
}

export async function updateBookingStatus(
  bookingId: string,
  status: BookingRecord['status'],
): Promise<RoarkDatabaseState> {
  return updateBooking(bookingId, { status });
}

export async function updateBooking(
  bookingId: string,
  updates: Partial<Pick<BookingRecord, 'status' | 'date' | 'timeSlot' | 'inspectorName' | 'notes'>>,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const target = db.bookings.find((b) => b.id === bookingId);
  if (!target) throw new Error('Booking not found');
  if (updates.status) target.status = updates.status;
  if (updates.date) target.date = updates.date;
  if (updates.timeSlot) target.timeSlot = updates.timeSlot;
  if (updates.inspectorName) target.inspectorName = updates.inspectorName;
  if (typeof updates.notes === 'string') target.notes = updates.notes;
  await writeLocalDb(db);
  return db;
}

export async function bulkUpdateBookings(
  bookingIds: string[],
  updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const idSet = new Set(bookingIds);
  for (const booking of db.bookings) {
    if (!idSet.has(booking.id)) continue;
    if (updates.status) booking.status = updates.status;
    if (updates.inspectorName) booking.inspectorName = updates.inspectorName;
  }
  await writeLocalDb(db);
  return db;
}

export async function appendThreadMessage(
  threadId: string,
  body: string,
  channel: UniboxMessage['channel'],
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const thread = db.threads.find((t) => t.id === threadId);
  if (!thread) throw new Error('Thread not found');
  const msg: UniboxMessage = {
    id: `msg-${Date.now()}`,
    sender: 'Rep',
    senderName: db.profile.name,
    channel,
    body,
    timestamp: 'Just now',
  };
  thread.messages.push(msg);
  thread.unread = false;
  thread.updatedAt = 'Just now';
  await writeLocalDb(db);
  return db;
}

export async function markThreadRead(threadId: string): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const thread = db.threads.find((t) => t.id === threadId);
  if (thread) {
    thread.unread = false;
    await writeLocalDb(db);
  }
  return db;
}

export async function triggerAiFollowup(): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const candidates = db.leads.filter((l) => l.stage === 'New' || l.stage === 'AI Outbound');
  const target = candidates[0] ?? db.leads[0];
  if (target) {
    if (target.stage === 'New') {
      target.stage = 'AI Outbound';
    } else if (target.stage === 'AI Outbound') {
      target.stage = 'Interested';
    }
    target.lastTouch = 'Just now';
    target.roarkScore = Math.min(99, target.roarkScore + 4);
    db.activities.unshift({
      id: `act-${Date.now()}`,
      message: `AI completed outbound call for ${target.name} in ${target.city.split(',')[0]}`,
      city: target.city.split(',')[0],
      category: 'call',
      timestampLabel: 'Just now',
      createdAt: new Date().toISOString(),
    });
    db.activities = db.activities.slice(0, 20);
    await writeLocalDb(db);
  }
  return db;
}

export async function updateProfileSettings(
  updates: Partial<UserProfile>,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  db.profile = { ...db.profile, ...updates };
  await writeLocalDb(db);
  return db;
}

export async function toggleIntegration(
  integrationId: string,
  connected: boolean,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  const item = db.integrations.find((i) => i.id === integrationId);
  if (!item) throw new Error('Integration not found');
  item.connected = connected;
  item.lastSync = connected ? 'Just now' : 'Disconnected';
  if (connected && item.syncedRecords === 0) {
    item.syncedRecords = 248;
    item.webhookUrl = `https://hooks.roark.ai/v2/crm/${item.id}`;
  }
  await writeLocalDb(db);
  return db;
}

export async function upsertTeamMember(
  member: Omit<TeamMember, 'id'> & { id?: string },
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  if (member.id) {
    const idx = db.team.findIndex((m) => m.id === member.id);
    if (idx !== -1) {
      db.team[idx] = { ...db.team[idx], ...member, id: member.id };
    }
  } else {
    db.team.push({ ...member, id: `tm-${Date.now()}` });
  }
  db.billing.seatsUsed = db.team.length;
  await writeLocalDb(db);
  return db;
}

export async function removeTeamMember(memberId: string): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  db.team = db.team.filter((m) => m.id !== memberId);
  db.billing.seatsUsed = db.team.length;
  await writeLocalDb(db);
  return db;
}

export async function updateBillingSettings(
  updates: Partial<BillingState>,
): Promise<RoarkDatabaseState> {
  const db = await readLocalDb();
  db.billing = { ...db.billing, ...updates };
  await writeLocalDb(db);
  return db;
}
