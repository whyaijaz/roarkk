import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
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
  RoofDocumentCategory,
  RoofDocumentRecord,
  TeamMember,
  UniboxMessage,
  UserProfile,
} from '../types/roark.ts';
import {
  evaluatePasswordStrength,
  isValidEmail,
  normalizeEmail,
  type AuthUser,
} from '../utils/auth.ts';
import { resolveConfinedStoragePath, validateDocumentUpload } from '../utils/storage.ts';
import { draftUniboxReplyWithGemini, generateFollowupBriefWithGemini } from './aiEngine.ts';
import {
  hashPassword,
  toPublicAuthUser,
  verifyPassword,
  type StoredAuthUser,
} from './auth.ts';
import {
  countSupabaseOperators,
  deleteRoofDocumentFromSupabase,
  deleteTeamMemberFromSupabase,
  enqueueSupabaseJob,
  fetchSupabaseOperatorProfile,
  fetchSupabaseState,
  getRoofDocumentSignedUrlFromSupabase,
  getSupabaseAdminClient,
  invokeSupabaseEdgeFunction,
  isSupabaseConfigured,
  listRoofDocumentsFromSupabase,
  listSupabaseQueueJobs,
  semanticSearchLeads,
  syncActivityToSupabase,
  syncBookingsToSupabase,
  syncClientToSupabase,
  syncDailyMetricToSupabase,
  syncIntegrationToSupabase,
  syncLeadToSupabase,
  syncLedgerRowToSupabase,
  syncSupabaseAuthSignup,
  syncTeamMemberToSupabase,
  syncThreadToSupabase,
  syncWorkspaceSettingsToSupabase,
  updateSupabaseAuthPassword,
  uploadRoofDocumentToSupabase,
  upsertSupabaseOperatorProfile,
  verifySupabasePasswordSignIn,
  type BackendJobRecord,
  type SemanticLeadMatch,
} from './supabaseBackbone.ts';

const DB_FILE_PATH = path.resolve(process.cwd(), '.roark-db.json');
const LOCAL_STORAGE_DIR = path.resolve(process.cwd(), '.roark-storage');

interface StoredDatabaseFile extends RoarkDatabaseState {
  authUsers?: StoredAuthUser[];
  backendJobs?: BackendJobRecord[];
  documents?: RoofDocumentRecord[];
  lastCronRunAt?: string;
}

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(100);

export function emitRealtimeChange(table: string, action: string): void {
  realtimeBus.emit('change', {
    table,
    action,
    timestamp: new Date().toISOString(),
  });
}

export function subscribeRealtimeChanges(
  listener: (payload: { table: string; action: string; timestamp: string }) => void,
): () => void {
  realtimeBus.on('change', listener);
  return () => {
    realtimeBus.off('change', listener);
  };
}

function cloneSeed(): StoredDatabaseFile {
  return JSON.parse(JSON.stringify(INITIAL_ROARK_DATA)) as StoredDatabaseFile;
}

function sanitizeState(db: StoredDatabaseFile): RoarkDatabaseState {
  const {
    authUsers: _omittedAuth,
    backendJobs: _omittedJobs,
    documents: _omittedDocs,
    lastCronRunAt: _omittedCron,
    ...clientState
  } = db;
  return clientState;
}

async function readLocalDb(): Promise<StoredDatabaseFile> {
  try {
    const raw = await fs.readFile(DB_FILE_PATH, 'utf8');
    return JSON.parse(raw) as StoredDatabaseFile;
  } catch {
    const seeded = cloneSeed();
    await writeLocalDb(seeded);
    return seeded;
  }
}

async function writeLocalDb(data: StoredDatabaseFile): Promise<void> {
  await fs.writeFile(DB_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

export async function getBootstrapState(): Promise<RoarkDatabaseState> {
  const localSeed = await readLocalDb();
  if (isSupabaseConfigured()) {
    try {
      const supaState = await fetchSupabaseState(sanitizeState(localSeed));
      if (supaState) return supaState;
    } catch (err) {
      console.error('Supabase bootstrap fallback to local store:', err);
    }
  }
  return sanitizeState(localSeed);
}

export async function createLead(
  input: Omit<Lead, 'id' | 'createdAt' | 'lastTouch'>,
): Promise<{ lead: Lead; state: RoarkDatabaseState }> {
  const lead: Lead = {
    ...input,
    id: `lead-${Date.now()}`,
    lastTouch: 'Just now',
    createdAt: new Date().toISOString(),
  };
  const activity: ActivityEvent = {
    id: `act-${Date.now()}`,
    message: `AI captured new lead ${lead.name} in ${lead.city.split(',')[0]}`,
    city: lead.city.split(',')[0],
    category: 'call',
    timestampLabel: 'Just now',
    createdAt: new Date().toISOString(),
    valueDelta: lead.jobValue,
  };

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncLeadToSupabase(lead),
      syncActivityToSupabase(activity),
      enqueueSupabaseJob('ai_lead_outreach', {
        lead_id: lead.id,
        name: lead.name,
        city: lead.city,
      }),
    ]);
    emitRealtimeChange('leads', 'insert');
    return { lead, state: await getBootstrapState() };
  }

  const db = await readLocalDb();
  db.leads.unshift(lead);
  db.activities.unshift(activity);
  db.activities = db.activities.slice(0, 20);
  await writeLocalDb(db);
  await enqueueWorkspaceJob('ai_lead_outreach', {
    lead_id: lead.id,
    name: lead.name,
    city: lead.city,
  });
  emitRealtimeChange('leads', 'insert');
  return { lead, state: sanitizeState(db) };
}

export async function updateLeadStage(
  leadId: string,
  nextStage: PipelineStage,
): Promise<RoarkDatabaseState> {
  const currentState = await getBootstrapState();
  const lead = currentState.leads.find((l) => l.id === leadId);
  if (!lead) {
    throw new Error('Lead not found');
  }

  const previousStage = lead.stage;
  lead.stage = nextStage;
  lead.lastTouch = 'Just now';

  if (nextStage === 'Closed' && lead.roarkScore < 95) {
    lead.roarkScore = 97;
  }

  let syncedLedgerRow: RevenueLedgerRow | null = null;
  let updatedBucket = null as RoarkDatabaseState['dailyMetrics'][number] | null;

  const shouldSyncLedger = ['Booked', 'Estimate Sent', 'Closed'].includes(nextStage);
  if (shouldSyncLedger) {
    const ledgerStatus =
      nextStage === 'Closed'
        ? 'Closed Won'
        : nextStage === 'Estimate Sent'
          ? 'Estimate Sent'
          : 'Inspection Booked';

    const existingRow = currentState.ledger.find((r) => r.leadId === lead.id);
    if (existingRow) {
      existingRow.status = ledgerStatus;
      existingRow.jobValue = lead.jobValue;
      syncedLedgerRow = existingRow;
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
      currentState.ledger.unshift(newLedgerRow);
      syncedLedgerRow = newLedgerRow;

      const todayBucket = currentState.dailyMetrics[currentState.dailyMetrics.length - 1];
      if (todayBucket) {
        todayBucket.currentMonth += lead.jobValue;
        todayBucket.inspectionsBooked += 1;
        updatedBucket = todayBucket;
      }
    }
  }

  let newActivity: ActivityEvent | null = null;
  if (previousStage !== nextStage) {
    const cityShort = lead.city.split(',')[0];
    newActivity = {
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
    };
  }

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncLeadToSupabase(lead),
      syncedLedgerRow ? syncLedgerRowToSupabase(syncedLedgerRow) : Promise.resolve(),
      updatedBucket ? syncDailyMetricToSupabase(updatedBucket) : Promise.resolve(),
      newActivity ? syncActivityToSupabase(newActivity) : Promise.resolve(),
    ]);
    emitRealtimeChange('leads', 'update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  const localLead = db.leads.find((l) => l.id === leadId);
  if (localLead) {
    localLead.stage = lead.stage;
    localLead.lastTouch = lead.lastTouch;
    localLead.roarkScore = lead.roarkScore;
  }
  if (syncedLedgerRow) {
    const idx = db.ledger.findIndex((r) => r.id === syncedLedgerRow!.id);
    if (idx >= 0) db.ledger[idx] = syncedLedgerRow;
    else db.ledger.unshift(syncedLedgerRow);
  }
  if (updatedBucket) {
    const idx = db.dailyMetrics.findIndex((d) => d.date === updatedBucket!.date);
    if (idx >= 0) db.dailyMetrics[idx] = updatedBucket;
  }
  if (newActivity) {
    db.activities.unshift(newActivity);
    db.activities = db.activities.slice(0, 20);
  }
  await writeLocalDb(db);
  emitRealtimeChange('leads', 'update');
  return sanitizeState(db);
}

export async function createClientRecord(
  input: Omit<ClientRecord, 'id'>,
): Promise<RoarkDatabaseState> {
  const client: ClientRecord = { ...input, id: `cli-${Date.now()}` };

  if (isSupabaseConfigured()) {
    await syncClientToSupabase(client);
    emitRealtimeChange('clients', 'insert');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  db.clients.unshift(client);
  await writeLocalDb(db);
  emitRealtimeChange('clients', 'insert');
  return sanitizeState(db);
}

export async function createBooking(
  input: Omit<BookingRecord, 'id'>,
): Promise<RoarkDatabaseState> {
  const booking: BookingRecord = { ...input, id: `bk-${Date.now()}` };
  const activity: ActivityEvent = {
    id: `act-${Date.now()}`,
    message: `Inspection booked for ${booking.homeownerName} in ${booking.city.split(',')[0]}`,
    city: booking.city.split(',')[0],
    category: 'booked',
    timestampLabel: 'Just now',
    createdAt: new Date().toISOString(),
    valueDelta: booking.estimatedValue,
  };

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncBookingsToSupabase([booking]),
      syncActivityToSupabase(activity),
      enqueueSupabaseJob('booking_confirmation_sms', {
        booking_id: booking.id,
        homeowner: booking.homeownerName,
        date: booking.date,
        time_slot: booking.timeSlot,
      }),
    ]);
    emitRealtimeChange('bookings', 'insert');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  db.bookings.unshift(booking);
  db.activities.unshift(activity);
  db.activities = db.activities.slice(0, 20);
  await writeLocalDb(db);
  await enqueueWorkspaceJob('booking_confirmation_sms', {
    booking_id: booking.id,
    homeowner: booking.homeownerName,
    date: booking.date,
    time_slot: booking.timeSlot,
  });
  emitRealtimeChange('bookings', 'insert');
  return sanitizeState(db);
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
  const state = await getBootstrapState();
  const target = state.bookings.find((b) => b.id === bookingId);
  if (!target) throw new Error('Booking not found');
  if (updates.status) target.status = updates.status;
  if (updates.date) target.date = updates.date;
  if (updates.timeSlot) target.timeSlot = updates.timeSlot;
  if (updates.inspectorName) target.inspectorName = updates.inspectorName;
  if (typeof updates.notes === 'string') target.notes = updates.notes;

  if (isSupabaseConfigured()) {
    await syncBookingsToSupabase([target]);
    emitRealtimeChange('bookings', 'update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  const idx = db.bookings.findIndex((b) => b.id === bookingId);
  if (idx >= 0) db.bookings[idx] = target;
  await writeLocalDb(db);
  emitRealtimeChange('bookings', 'update');
  return sanitizeState(db);
}

export async function bulkUpdateBookings(
  bookingIds: string[],
  updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const idSet = new Set(bookingIds);
  const updatedRows: BookingRecord[] = [];
  for (const booking of state.bookings) {
    if (!idSet.has(booking.id)) continue;
    if (updates.status) booking.status = updates.status;
    if (updates.inspectorName) booking.inspectorName = updates.inspectorName;
    updatedRows.push(booking);
  }

  if (isSupabaseConfigured()) {
    await syncBookingsToSupabase(updatedRows);
    emitRealtimeChange('bookings', 'bulk_update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  for (const booking of db.bookings) {
    if (!idSet.has(booking.id)) continue;
    if (updates.status) booking.status = updates.status;
    if (updates.inspectorName) booking.inspectorName = updates.inspectorName;
  }
  await writeLocalDb(db);
  emitRealtimeChange('bookings', 'bulk_update');
  return sanitizeState(db);
}

export async function appendThreadMessage(
  threadId: string,
  body: string,
  channel: UniboxMessage['channel'],
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const thread = state.threads.find((t) => t.id === threadId);
  if (!thread) throw new Error('Thread not found');

  const msg: UniboxMessage = {
    id: `msg-${Date.now()}`,
    sender: 'Rep',
    senderName: state.profile.name,
    channel,
    body,
    timestamp: 'Just now',
  };
  thread.messages.push(msg);
  thread.unread = false;
  thread.updatedAt = 'Just now';

  if (isSupabaseConfigured()) {
    await syncThreadToSupabase(thread);
    emitRealtimeChange('unibox_threads', 'update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  const localThread = db.threads.find((t) => t.id === threadId);
  if (localThread) {
    localThread.messages.push(msg);
    localThread.unread = false;
    localThread.updatedAt = 'Just now';
  }
  await writeLocalDb(db);
  emitRealtimeChange('unibox_threads', 'update');
  return sanitizeState(db);
}

export async function markThreadRead(threadId: string): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const thread = state.threads.find((t) => t.id === threadId);
  if (!thread) return state;
  thread.unread = false;

  if (isSupabaseConfigured()) {
    await syncThreadToSupabase(thread);
    emitRealtimeChange('unibox_threads', 'read');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  const localThread = db.threads.find((t) => t.id === threadId);
  if (localThread) localThread.unread = false;
  await writeLocalDb(db);
  emitRealtimeChange('unibox_threads', 'read');
  return sanitizeState(db);
}

export async function draftThreadAiReply(
  threadId: string,
  channel: 'SMS' | 'Email',
): Promise<{
  draft: string;
  rationale: string;
  suggestedSlot: string;
  engine: string;
}> {
  if (isSupabaseConfigured()) {
    const edgeRes = await invokeSupabaseEdgeFunction('roark-ai-engine', {
      action: 'draft_reply',
      thread_id: threadId,
      channel,
    });
    if (edgeRes.invokedRemote && edgeRes.data && typeof edgeRes.data === 'object') {
      const d = edgeRes.data as Record<string, unknown>;
      if (typeof d.draft === 'string') {
        return {
          draft: d.draft,
          rationale: String(d.rationale ?? ''),
          suggestedSlot: String(d.suggestedSlot ?? ''),
          engine: String(d.engine ?? 'supabase-edge-gemini'),
        };
      }
    }
  }

  const state = await getBootstrapState();
  const thread = state.threads.find((t) => t.id === threadId);
  if (!thread) throw new Error('Conversation thread not found.');

  const semantic = await semanticSearchLeads(
    `${thread.leadName} ${thread.city} ${thread.aiSummary}`,
    state.leads,
    3,
  );

  const aiResult = await draftUniboxReplyWithGemini({
    thread,
    channel,
    similarDeals: semantic.matches,
  });

  return {
    ...aiResult,
    engine: semantic.engine === 'supabase-pgvector' ? 'gemini-pgvector' : 'gemini-4-hydrogen',
  };
}

export async function triggerAiFollowup(): Promise<RoarkDatabaseState> {
  if (isSupabaseConfigured()) {
    const edgeRes = await invokeSupabaseEdgeFunction('roark-ai-engine', {
      action: 'ai_followup',
    });
    if (edgeRes.invokedRemote) {
      emitRealtimeChange('leads', 'ai_followup');
      return getBootstrapState();
    }
  }

  const state = await getBootstrapState();
  const candidates = state.leads.filter((l) => l.stage === 'New' || l.stage === 'AI Outbound');
  const target = candidates[0] ?? state.leads[0];

  if (target) {
    if (target.stage === 'New') {
      target.stage = 'AI Outbound';
    } else if (target.stage === 'AI Outbound') {
      target.stage = 'Interested';
    }
    target.lastTouch = 'Just now';
    target.roarkScore = Math.min(99, target.roarkScore + 4);

    let headline = `AI completed outbound call for ${target.name} in ${target.city.split(',')[0]}`;
    try {
      const brief = await generateFollowupBriefWithGemini(target);
      headline = brief.headline;
    } catch {
      // Keep operational trigger working cleanly even if GEMINI_API_KEY is unset
    }

    const activity: ActivityEvent = {
      id: `act-${Date.now()}`,
      message: headline,
      city: target.city.split(',')[0],
      category: 'call',
      timestampLabel: 'Just now',
      createdAt: new Date().toISOString(),
    };

    if (isSupabaseConfigured()) {
      await Promise.all([
        syncLeadToSupabase(target),
        syncActivityToSupabase(activity),
        invokeSupabaseEdgeFunction('roark-lead-dispatcher', {
          action: 'index_and_dispatch',
          lead_id: target.id,
        }),
      ]);
      emitRealtimeChange('leads', 'ai_followup');
      return getBootstrapState();
    }

    const db = await readLocalDb();
    const localTarget = db.leads.find((l) => l.id === target.id);
    if (localTarget) {
      localTarget.stage = target.stage;
      localTarget.lastTouch = target.lastTouch;
      localTarget.roarkScore = target.roarkScore;
    }
    db.activities.unshift(activity);
    db.activities = db.activities.slice(0, 20);
    await writeLocalDb(db);
    emitRealtimeChange('leads', 'ai_followup');
    return sanitizeState(db);
  }
  return state;
}

export async function updateProfileSettings(
  updates: Partial<UserProfile>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const nextProfile = { ...state.profile, ...updates };

  if (isSupabaseConfigured()) {
    await syncWorkspaceSettingsToSupabase(nextProfile, state.billing);
    emitRealtimeChange('workspace_settings', 'update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  db.profile = nextProfile;
  await writeLocalDb(db);
  emitRealtimeChange('workspace_settings', 'update');
  return sanitizeState(db);
}

export async function toggleIntegration(
  integrationId: string,
  connected: boolean,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const item = state.integrations.find((i) => i.id === integrationId);
  if (!item) throw new Error('Integration not found');

  item.connected = connected;
  item.lastSync = connected ? 'Just now' : 'Disconnected';
  if (connected && item.syncedRecords === 0) {
    item.syncedRecords = 248;
    item.webhookUrl = `https://hooks.roark.ai/v2/crm/${item.id}`;
  }

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncIntegrationToSupabase(item),
      enqueueSupabaseJob('crm_integration_sync', {
        integration_id: item.id,
        connected,
      }),
    ]);
    emitRealtimeChange('integrations', 'update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  const localItem = db.integrations.find((i) => i.id === integrationId);
  if (localItem) Object.assign(localItem, item);
  await writeLocalDb(db);
  await enqueueWorkspaceJob('crm_integration_sync', {
    integration_id: item.id,
    connected,
  });
  emitRealtimeChange('integrations', 'update');
  return sanitizeState(db);
}

export async function upsertTeamMember(
  member: Omit<TeamMember, 'id'> & { id?: string },
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  let saved: TeamMember;
  let nextTeam = [...state.team];
  if (member.id) {
    const idx = nextTeam.findIndex((m) => m.id === member.id);
    if (idx !== -1) {
      saved = { ...nextTeam[idx], ...member, id: member.id };
      nextTeam[idx] = saved;
    } else {
      saved = { ...member, id: member.id };
      nextTeam.push(saved);
    }
  } else {
    saved = { ...member, id: `tm-${Date.now()}` };
    nextTeam.push(saved);
  }
  const nextBilling = { ...state.billing, seatsUsed: nextTeam.length };

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncTeamMemberToSupabase(saved),
      syncWorkspaceSettingsToSupabase(state.profile, nextBilling),
    ]);
    emitRealtimeChange('team_members', 'upsert');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  db.team = nextTeam;
  db.billing = nextBilling;
  await writeLocalDb(db);
  emitRealtimeChange('team_members', 'upsert');
  return sanitizeState(db);
}

export async function removeTeamMember(memberId: string): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const nextTeam = state.team.filter((m) => m.id !== memberId);
  const nextBilling = { ...state.billing, seatsUsed: nextTeam.length };

  if (isSupabaseConfigured()) {
    await Promise.all([
      deleteTeamMemberFromSupabase(memberId),
      syncWorkspaceSettingsToSupabase(state.profile, nextBilling),
    ]);
    emitRealtimeChange('team_members', 'delete');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  db.team = nextTeam;
  db.billing = nextBilling;
  await writeLocalDb(db);
  emitRealtimeChange('team_members', 'delete');
  return sanitizeState(db);
}

export async function updateBillingSettings(
  updates: Partial<BillingState>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState();
  const nextBilling = { ...state.billing, ...updates };

  if (isSupabaseConfigured()) {
    await syncWorkspaceSettingsToSupabase(state.profile, nextBilling);
    emitRealtimeChange('workspace_settings', 'update');
    return getBootstrapState();
  }

  const db = await readLocalDb();
  db.billing = nextBilling;
  await writeLocalDb(db);
  emitRealtimeChange('workspace_settings', 'update');
  return sanitizeState(db);
}

// Supabase Storage + Local Confined Fallback
export async function listWorkspaceDocuments(filter?: {
  clientId?: string;
  bookingId?: string;
  leadId?: string;
}): Promise<RoofDocumentRecord[]> {
  if (isSupabaseConfigured()) {
    const remote = await listRoofDocumentsFromSupabase(filter);
    if (remote) return remote;
  }

  const db = await readLocalDb();
  return (db.documents ?? []).filter((doc) => {
    if (filter?.clientId && doc.clientId !== filter.clientId) return false;
    if (filter?.bookingId && doc.bookingId !== filter.bookingId) return false;
    if (filter?.leadId && doc.leadId !== filter.leadId) return false;
    return true;
  });
}

export async function uploadWorkspaceDocument(input: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  category: RoofDocumentCategory;
  uploadedBy: string;
  clientId?: string;
  bookingId?: string;
  leadId?: string;
}): Promise<RoofDocumentRecord> {
  const cleanBase64 = input.base64Data.includes(',')
    ? input.base64Data.split(',')[1] ?? ''
    : input.base64Data;
  const buffer = Buffer.from(cleanBase64, 'base64');

  const check = validateDocumentUpload({
    fileName: input.fileName,
    mimeType: input.mimeType,
    byteLength: buffer.byteLength,
  });
  if (!check.ok) {
    throw new Error(`VALIDATION:${check.error}`);
  }

  const docId = `doc-${crypto.randomUUID()}`;
  if (isSupabaseConfigured()) {
    const remoteRecord = await uploadRoofDocumentToSupabase({
      id: docId,
      fileName: check.safeName,
      mimeType: input.mimeType,
      buffer,
      category: input.category,
      uploadedBy: input.uploadedBy,
      clientId: input.clientId,
      bookingId: input.bookingId,
      leadId: input.leadId,
    });
    if (remoteRecord) {
      await enqueueSupabaseJob('document_index', {
        doc_id: remoteRecord.id,
        file_name: remoteRecord.fileName,
        category: remoteRecord.category,
        lead_id: remoteRecord.leadId ?? null,
      });
      emitRealtimeChange('roof_documents', 'insert');
      return remoteRecord;
    }
  }

  const folder = input.clientId
    ? `clients/${input.clientId.replace(/[^a-zA-Z0-9_-]/g, '')}`
    : input.bookingId
      ? `bookings/${input.bookingId.replace(/[^a-zA-Z0-9_-]/g, '')}`
      : 'workspace';
  const relativeStoragePath = `${folder}/${docId}-${check.safeName}`;
  const fullPath = resolveConfinedStoragePath(LOCAL_STORAGE_DIR, relativeStoragePath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);

  const record: RoofDocumentRecord = {
    id: docId,
    clientId: input.clientId,
    bookingId: input.bookingId,
    leadId: input.leadId,
    fileName: check.safeName,
    mimeType: input.mimeType,
    sizeBytes: buffer.byteLength,
    category: input.category,
    storageBucket: 'roof-documents',
    storagePath: relativeStoragePath,
    uploadedBy: input.uploadedBy,
    createdAt: new Date().toISOString(),
  };

  const db = await readLocalDb();
  db.documents = [record, ...(db.documents ?? [])];
  await writeLocalDb(db);
  emitRealtimeChange('roof_documents', 'insert');
  return record;
}

export async function getWorkspaceDocumentDownload(docId: string): Promise<{
  record: RoofDocumentRecord;
  signedUrl?: string;
  localFilePath?: string;
} | null> {
  const docs = await listWorkspaceDocuments();
  const record = docs.find((d) => d.id === docId);
  if (!record) return null;

  if (isSupabaseConfigured()) {
    const edgeRes = await invokeSupabaseEdgeFunction('roark-ai-engine', {
      action: 'storage_signed_url',
      storage_path: record.storagePath,
    });
    if (edgeRes.invokedRemote && edgeRes.data && typeof edgeRes.data === 'object') {
      const url = (edgeRes.data as { signedUrl?: string }).signedUrl;
      if (url) return { record, signedUrl: url };
    }
    const directUrl = await getRoofDocumentSignedUrlFromSupabase(record.storagePath);
    if (directUrl) return { record, signedUrl: directUrl };
  }

  const localFilePath = resolveConfinedStoragePath(LOCAL_STORAGE_DIR, record.storagePath);
  return { record, localFilePath };
}

export async function deleteWorkspaceDocument(docId: string): Promise<void> {
  if (isSupabaseConfigured()) {
    const deleted = await deleteRoofDocumentFromSupabase(docId);
    if (deleted) {
      emitRealtimeChange('roof_documents', 'delete');
      return;
    }
  }

  const db = await readLocalDb();
  const target = (db.documents ?? []).find((d) => d.id === docId);
  if (target) {
    try {
      const fullPath = resolveConfinedStoragePath(LOCAL_STORAGE_DIR, target.storagePath);
      await fs.unlink(fullPath);
    } catch {
      // Ignore if file already missing on disk
    }
  }
  db.documents = (db.documents ?? []).filter((d) => d.id !== docId);
  await writeLocalDb(db);
  emitRealtimeChange('roof_documents', 'delete');
}

// Auth Operations (Supabase Auth Primary + Local Fallback)
export async function hasRegisteredAccounts(): Promise<boolean> {
  if (isSupabaseConfigured()) {
    const count = await countSupabaseOperators();
    if (count !== null && count > 0) return true;
  }
  const db = await readLocalDb();
  return Array.isArray(db.authUsers) && db.authUsers.length > 0;
}

export async function findAuthUserById(userId: string): Promise<AuthUser | null> {
  if (isSupabaseConfigured()) {
    const profile = await fetchSupabaseOperatorProfile(userId);
    if (profile) return profile;
  }
  const db = await readLocalDb();
  const match = (db.authUsers ?? []).find((u) => u.id === userId);
  return match ? toPublicAuthUser(match) : null;
}

export async function registerAuthUser(input: {
  name: string;
  companyName: string;
  email: string;
  password: string;
  roleTitle?: string;
}): Promise<{ user: AuthUser; state: RoarkDatabaseState }> {
  const name = input.name.trim();
  const companyName = input.companyName.trim();
  const email = normalizeEmail(input.email);
  const roleTitle = (input.roleTitle || 'VP of Operations').trim();

  if (name.length < 2 || companyName.length < 2 || !isValidEmail(email)) {
    throw new Error('VALIDATION:Provide a valid name, roofing company, and work email.');
  }
  if (!evaluatePasswordStrength(input.password).isAcceptable) {
    throw new Error(
      'VALIDATION:Password must be at least 8 characters and include uppercase, lowercase, and a number.',
    );
  }

  const db = await readLocalDb();
  const users = db.authUsers ?? [];
  if (!isSupabaseConfigured() && users.some((u) => normalizeEmail(u.email) === email)) {
    throw new Error('CONFLICT:An account with this work email already exists.');
  }

  const avatarOptions = ['zoia', 'derek', 'hannah', 'mateo'];
  const avatarId = avatarOptions[users.length % avatarOptions.length] ?? 'zoia';

  const supaSync = await syncSupabaseAuthSignup({
    email,
    password: input.password,
    name,
    companyName,
    roleTitle,
    avatarId,
  });

  const newUser: StoredAuthUser = {
    id: supaSync.supabaseUserId || `usr-${crypto.randomUUID()}`,
    name,
    email,
    companyName,
    roleTitle,
    avatarId,
    authProvider: 'email',
    passwordHash: hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };

  db.authUsers = [newUser, ...users.filter((u) => normalizeEmail(u.email) !== email)];
  db.profile = {
    ...db.profile,
    name: newUser.name,
    email: newUser.email,
    companyName: newUser.companyName,
    roleTitle: newUser.roleTitle,
    avatarId: newUser.avatarId,
    passwordLastChanged: new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }),
  };

  await writeLocalDb(db);
  await syncWorkspaceSettingsToSupabase(db.profile, db.billing);
  return { user: toPublicAuthUser(newUser), state: await getBootstrapState() };
}

export async function authenticateAuthUser(input: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; state: RoarkDatabaseState } | null> {
  const email = normalizeEmail(input.email);
  if (!email || !input.password) return null;

  const db = await readLocalDb();
  const users = db.authUsers ?? [];

  if (isSupabaseConfigured()) {
    const supaUser = await verifySupabasePasswordSignIn(email, input.password);
    if (supaUser) {
      const publicUser: AuthUser = {
        id: supaUser.id,
        name: supaUser.name || email.split('@')[0],
        email,
        companyName: supaUser.companyName || db.profile.companyName,
        roleTitle: supaUser.roleTitle || 'VP of Operations',
        avatarId: supaUser.avatarId || 'zoia',
        authProvider: 'email',
      };
      await syncWorkspaceSettingsToSupabase(
        {
          ...db.profile,
          name: publicUser.name,
          email: publicUser.email,
          companyName: publicUser.companyName,
          roleTitle: publicUser.roleTitle,
          avatarId: publicUser.avatarId,
        },
        db.billing,
      );
      return { user: publicUser, state: await getBootstrapState() };
    }
  }

  const match = users.find((u) => normalizeEmail(u.email) === email);
  if (match && verifyPassword(input.password, match.passwordHash)) {
    db.profile = {
      ...db.profile,
      name: match.name,
      email: match.email,
      companyName: match.companyName,
      roleTitle: match.roleTitle,
      avatarId: match.avatarId,
    };
    await writeLocalDb(db);
    await syncWorkspaceSettingsToSupabase(db.profile, db.billing);
    return {
      user: toPublicAuthUser(match),
      state: await getBootstrapState(),
    };
  }

  return null;
}

export async function upsertGoogleAuthUser(input: {
  email: string;
  name: string;
  googleSub?: string;
  supabaseUserId?: string;
}): Promise<{ user: AuthUser; state: RoarkDatabaseState }> {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) {
    throw new Error('VALIDATION:Google account did not return a valid email address.');
  }

  const db = await readLocalDb();
  const users = db.authUsers ?? [];
  let existing = users.find((u) => normalizeEmail(u.email) === email);

  if (existing) {
    if (input.supabaseUserId) existing.id = input.supabaseUserId;
    existing.name = input.name.trim() || existing.name;
    existing.authProvider = 'google';
    if (input.googleSub) existing.googleSub = input.googleSub;
  } else {
    const avatarOptions = ['zoia', 'derek', 'hannah', 'mateo'];
    const avatarId = avatarOptions[users.length % avatarOptions.length] ?? 'zoia';
    existing = {
      id: input.supabaseUserId || `usr-${crypto.randomUUID()}`,
      name: input.name.trim() || email.split('@')[0],
      email,
      companyName: db.profile.companyName || 'Apex Crest Roofing & Restoration',
      roleTitle: 'VP of Operations',
      avatarId,
      authProvider: 'google',
      googleSub: input.googleSub,
      passwordHash: '',
      createdAt: new Date().toISOString(),
    };
    db.authUsers = [existing, ...users];
  }

  db.profile = {
    ...db.profile,
    name: existing.name,
    email: existing.email,
    companyName: existing.companyName,
    roleTitle: existing.roleTitle,
    avatarId: existing.avatarId,
  };

  await writeLocalDb(db);
  await Promise.all([
    upsertSupabaseOperatorProfile({
      id: existing.id,
      email: existing.email,
      fullName: existing.name,
      companyName: existing.companyName,
      roleTitle: existing.roleTitle,
      avatarId: existing.avatarId,
      authProvider: 'google',
      googleSub: existing.googleSub,
    }),
    syncWorkspaceSettingsToSupabase(db.profile, db.billing),
  ]);

  return {
    user: toPublicAuthUser(existing),
    state: await getBootstrapState(),
  };
}

export async function changeAuthPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<RoarkDatabaseState> {
  if (!evaluatePasswordStrength(newPassword).isAcceptable) {
    throw new Error(
      'VALIDATION:New password must be at least 8 characters and include uppercase, lowercase, and a number.',
    );
  }

  const db = await readLocalDb();
  const users = db.authUsers ?? [];
  const target = users.find((u) => u.id === userId);
  if (target && target.passwordHash && !verifyPassword(currentPassword, target.passwordHash)) {
    throw new Error('INVALID_CURRENT:Current password is incorrect.');
  }

  if (isSupabaseConfigured()) {
    await updateSupabaseAuthPassword(userId, newPassword);
  } else if (!target) {
    throw new Error('NOT_FOUND:Operator account not found.');
  }

  if (target) {
    target.passwordHash = hashPassword(newPassword);
  }
  db.profile.passwordLastChanged = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  await writeLocalDb(db);
  await syncWorkspaceSettingsToSupabase(db.profile, db.billing);
  return getBootstrapState();
}

export async function searchWorkspaceLeadsSemantic(
  query: string,
  limit = 8,
): Promise<{ engine: 'supabase-pgvector' | 'local-vector'; matches: SemanticLeadMatch[] }> {
  const state = await getBootstrapState();
  return semanticSearchLeads(query, state.leads, limit);
}

export async function enqueueWorkspaceJob(
  jobType: string,
  payload: Record<string, unknown>,
  delaySeconds = 0,
): Promise<BackendJobRecord> {
  const now = Date.now();
  const scheduledFor = new Date(now + Math.max(0, delaySeconds) * 1000).toISOString();
  const remoteId = await enqueueSupabaseJob(jobType, payload, delaySeconds);

  const job: BackendJobRecord = {
    id: remoteId || `job-${crypto.randomUUID()}`,
    jobType,
    payload,
    status: 'queued',
    attempts: 0,
    scheduledFor,
    createdAt: new Date(now).toISOString(),
  };

  if (!isSupabaseConfigured()) {
    const db = await readLocalDb();
    db.backendJobs = [job, ...(db.backendJobs ?? [])].slice(0, 100);
    await writeLocalDb(db);
  }
  return job;
}

export async function getQueueSnapshot(): Promise<{
  jobs: BackendJobRecord[];
  lastCronRunAt: string | null;
}> {
  const db = await readLocalDb();
  if (isSupabaseConfigured()) {
    const supaJobs = await listSupabaseQueueJobs();
    if (supaJobs) {
      return {
        jobs: supaJobs,
        lastCronRunAt: db.lastCronRunAt ?? null,
      };
    }
  }
  return {
    jobs: (db.backendJobs ?? []).slice(0, 50),
    lastCronRunAt: db.lastCronRunAt ?? null,
  };
}

export async function processWorkspaceQueue(batchSize = 10): Promise<{
  processedCount: number;
  remoteInvoked: boolean;
  jobs: BackendJobRecord[];
}> {
  const remoteResult = await invokeSupabaseEdgeFunction('roark-queue-worker', { batchSize });
  if (remoteResult.invokedRemote) {
    const snapshot = await getQueueSnapshot();
    const remoteData = (remoteResult.data ?? {}) as { processedCount?: number };
    return {
      processedCount: Number(remoteData.processedCount ?? 0),
      remoteInvoked: true,
      jobs: snapshot.jobs.slice(0, 25),
    };
  }

  const db = await readLocalDb();
  const now = Date.now();
  const jobs = db.backendJobs ?? [];
  let processedCount = 0;

  for (const job of jobs) {
    if (processedCount >= batchSize) break;
    if (job.status !== 'queued') continue;
    if (new Date(job.scheduledFor).getTime() > now) continue;

    job.attempts += 1;
    job.status = 'completed';
    job.completedAt = new Date().toISOString();
    processedCount += 1;
  }

  db.backendJobs = jobs;
  await writeLocalDb(db);
  return {
    processedCount,
    remoteInvoked: false,
    jobs: jobs.slice(0, 25),
  };
}

export async function triggerWorkspaceCron(): Promise<{
  lastCronRunAt: string;
  queuedSweeps: number;
  processedJobs: number;
  remoteInvoked: boolean;
}> {
  const remoteResult = await invokeSupabaseEdgeFunction('roark-cron-rollup', {});
  const state = await getBootstrapState();
  const staleLeads = state.leads
    .filter((l) => l.stage === 'New' || l.stage === 'AI Outbound')
    .slice(0, 3);

  let queuedSweeps = 0;
  if (!remoteResult.invokedRemote) {
    for (const lead of staleLeads) {
      await enqueueWorkspaceJob('ai_followup_sweep', {
        lead_id: lead.id,
        stage: lead.stage,
        source: 'cron_rollup',
      });
      queuedSweeps += 1;
    }
  }

  const queueResult = await processWorkspaceQueue(10);
  const refreshed = await readLocalDb();
  const nowIso = new Date().toISOString();
  refreshed.lastCronRunAt = nowIso;
  await writeLocalDb(refreshed);

  return {
    lastCronRunAt: nowIso,
    queuedSweeps,
    processedJobs: queueResult.processedCount,
    remoteInvoked: remoteResult.invokedRemote,
  };
}
