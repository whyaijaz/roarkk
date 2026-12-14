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
  DailyRevenuePoint,
  IntegrationItem,
  Lead,
  PipelineStage,
  RevenueLedgerRow,
  RoarkDatabaseState,
  RoofDocumentCategory,
  RoofDocumentRecord,
  TeamMember,
  UniboxMessage,
  UniboxThread,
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
  deleteBookingFromSupabase,
  deleteClientFromSupabase,
  deleteLeadFromSupabase,
  deleteLedgerRowFromSupabase,
  deleteRoofDocumentFromSupabase,
  deleteTeamMemberFromSupabase,
  enqueueSupabaseJob,
  fetchSupabaseOperatorProfile,
  fetchSupabaseState,
  getRoofDocumentSignedUrlFromSupabase,
  invokeSupabaseEdgeFunction,
  isSupabaseConfigured,
  listRoofDocumentsFromSupabase,
  listSupabaseQueueJobs,
  requestSupabasePasswordReset,
  seedSupabaseWorkspace,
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

interface StoredWorkspaceData extends RoarkDatabaseState {
  backendJobs?: BackendJobRecord[];
  documents?: RoofDocumentRecord[];
  lastCronRunAt?: string;
}

interface StoredMultiTenantFile {
  version: 2;
  authUsers: StoredAuthUser[];
  workspaces: Record<string, StoredWorkspaceData>;
}

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(120);

let dbLock: Promise<unknown> = Promise.resolve();
function withDbLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = dbLock.then(fn, fn);
  dbLock = next.catch(() => undefined);
  return next;
}

export function emitRealtimeChange(workspaceId: string, table: string, action: string): void {
  realtimeBus.emit('change', {
    workspaceId,
    table,
    action,
    timestamp: new Date().toISOString(),
  });
}

export function subscribeRealtimeChanges(
  listener: (payload: {
    workspaceId: string;
    table: string;
    action: string;
    timestamp: string;
  }) => void,
): () => void {
  realtimeBus.on('change', listener);
  return () => {
    realtimeBus.off('change', listener);
  };
}

function scopeWorkspaceIdPrefix(workspaceId: string, id: string): string {
  if (!workspaceId || workspaceId === 'ws-default') return id;
  if (id.startsWith(`${workspaceId}--`)) return id;
  return `${workspaceId}--${id}`;
}

function cloneSampleWorkspace(workspaceId = 'ws-default'): StoredWorkspaceData {
  const cloned = JSON.parse(JSON.stringify(INITIAL_ROARK_DATA)) as StoredWorkspaceData;
  cloned.workspaceId = workspaceId;
  cloned.isSeededSample = true;

  if (workspaceId !== 'ws-default') {
    cloned.leads = cloned.leads.map((l) => ({
      ...l,
      id: scopeWorkspaceIdPrefix(workspaceId, l.id),
    }));
    cloned.clients = cloned.clients.map((c) => ({
      ...c,
      id: scopeWorkspaceIdPrefix(workspaceId, c.id),
    }));
    cloned.bookings = cloned.bookings.map((b) => ({
      ...b,
      id: scopeWorkspaceIdPrefix(workspaceId, b.id),
      leadId: b.leadId ? scopeWorkspaceIdPrefix(workspaceId, b.leadId) : undefined,
    }));
    cloned.ledger = cloned.ledger.map((r) => ({
      ...r,
      id: scopeWorkspaceIdPrefix(workspaceId, r.id),
      leadId: r.leadId ? scopeWorkspaceIdPrefix(workspaceId, r.leadId) : undefined,
    }));
    cloned.threads = cloned.threads.map((t) => ({
      ...t,
      id: scopeWorkspaceIdPrefix(workspaceId, t.id),
    }));
    cloned.activities = cloned.activities.map((a) => ({
      ...a,
      id: scopeWorkspaceIdPrefix(workspaceId, a.id),
    }));
    cloned.team = cloned.team.map((m) => ({
      ...m,
      id: scopeWorkspaceIdPrefix(workspaceId, m.id),
    }));
    cloned.integrations = cloned.integrations.map((i) => ({
      ...i,
      id: scopeWorkspaceIdPrefix(workspaceId, i.id),
    }));
  }

  return cloned;
}

function createFreshWorkspaceData(input: {
  workspaceId: string;
  name: string;
  email: string;
  companyName: string;
  roleTitle: string;
  avatarId: string;
}): StoredWorkspaceData {
  const planEndDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString(
    'en-US',
    { month: 'long', day: 'numeric', year: 'numeric' },
  );

  const integrations: IntegrationItem[] = INITIAL_ROARK_DATA.integrations.map((item) => ({
    ...item,
    id: scopeWorkspaceIdPrefix(input.workspaceId, item.id),
    connected: false,
    lastSync: 'Not connected',
    syncedRecords: 0,
    webhookUrl: '',
  }));

  return {
    workspaceId: input.workspaceId,
    storageMode: isSupabaseConfigured() ? 'supabase' : 'local-postgres-sync',
    isSeededSample: false,
    profile: {
      name: input.name,
      email: input.email,
      companyName: input.companyName,
      phone: '',
      roleTitle: input.roleTitle,
      avatarId: input.avatarId as UserProfile['avatarId'],
      timezone: 'America/Chicago (CST)',
      passwordLastChanged: new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      }),
    },
    billing: {
      planName: 'Enterprise Recovery',
      monthlyPrice: 797,
      billingCycle: 'Monthly',
      planEndDate,
      status: 'Active',
      seatsUsed: 1,
      seatsIncluded: 12,
      cardLast4: '4242',
      cardBrand: 'Corporate Card',
    },
    integrations,
    team: [
      {
        id: `tm-${crypto.randomUUID().slice(0, 8)}`,
        name: input.name,
        email: input.email,
        role: 'AI Ops Admin',
        territory: 'Primary Market',
        activeJobs: 0,
        closeRate: 0,
        status: 'Active',
      },
    ],
    leads: [],
    clients: [],
    bookings: [],
    ledger: [],
    threads: [],
    activities: [],
    dailyMetrics: [],
    backendJobs: [],
    documents: [],
  };
}

function sanitizeWorkspaceState(ws: StoredWorkspaceData, workspaceId: string): RoarkDatabaseState {
  const {
    backendJobs: _omittedJobs,
    documents: _omittedDocs,
    lastCronRunAt: _omittedCron,
    ...clientState
  } = ws;
  return {
    ...clientState,
    workspaceId,
    isSeededSample: Boolean(ws.isSeededSample),
  };
}

async function readStoreFile(): Promise<StoredMultiTenantFile> {
  try {
    const raw = await fs.readFile(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && parsed['version'] === 2 && typeof parsed['workspaces'] === 'object') {
      const store = parsed as unknown as StoredMultiTenantFile;
      store.authUsers = store.authUsers ?? [];
      store.workspaces = store.workspaces ?? {};
      return store;
    }

    // Legacy single-workspace file migration -> ws-default
    const legacy = parsed as unknown as StoredWorkspaceData & { authUsers?: StoredAuthUser[] };
    const authUsers = (legacy.authUsers ?? []).map((u) => ({
      ...u,
      workspaceId: u.workspaceId || 'ws-default',
    }));
    const { authUsers: _removed, ...wsOnly } = legacy;
    const migrated: StoredMultiTenantFile = {
      version: 2,
      authUsers,
      workspaces: {
        'ws-default': {
          ...wsOnly,
          workspaceId: 'ws-default',
        },
      },
    };
    await writeStoreFile(migrated);
    return migrated;
  } catch {
    const initial: StoredMultiTenantFile = {
      version: 2,
      authUsers: [],
      workspaces: {
        'ws-default': cloneSampleWorkspace('ws-default'),
      },
    };
    await writeStoreFile(initial);
    return initial;
  }
}

async function writeStoreFile(data: StoredMultiTenantFile): Promise<void> {
  await fs.writeFile(DB_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function ensureWorkspace(store: StoredMultiTenantFile, workspaceId: string): StoredWorkspaceData {
  if (!store.workspaces[workspaceId]) {
    const owner = store.authUsers.find((u) => u.workspaceId === workspaceId);
    if (owner) {
      store.workspaces[workspaceId] = createFreshWorkspaceData({
        workspaceId,
        name: owner.name,
        email: owner.email,
        companyName: owner.companyName,
        roleTitle: owner.roleTitle,
        avatarId: owner.avatarId,
      });
    } else {
      store.workspaces[workspaceId] = cloneSampleWorkspace(workspaceId);
    }
  }
  return store.workspaces[workspaceId];
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDayShort(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-US', { month: 'short', day: '2-digit', timeZone: 'UTC' });
}

function syncDailyMetricsFromWorkspace(ws: StoredWorkspaceData): DailyRevenuePoint | null {
  const todayIso = getTodayIso();
  const monthPrefix = ws.ledger[0]?.bookedDate?.slice(0, 7) || todayIso.slice(0, 7);
  const targetDate = ws.dailyMetrics[ws.dailyMetrics.length - 1]?.date || todayIso;

  const ledgerByDate = new Map<string, number>();
  for (const row of ws.ledger) {
    if (row.bookedDate.startsWith(monthPrefix)) {
      ledgerByDate.set(row.bookedDate, (ledgerByDate.get(row.bookedDate) ?? 0) + row.jobValue);
    }
  }

  if (ws.dailyMetrics.length === 0) {
    if (ws.ledger.length === 0 && ws.leads.length === 0 && ws.bookings.length === 0) {
      return null;
    }
    const todayMetric: DailyRevenuePoint = {
      day: formatDayShort(targetDate),
      date: targetDate,
      currentMonth: ledgerByDate.get(targetDate) ?? ws.ledger.reduce((s, r) => s + r.jobValue, 0),
      lastMonth: 0,
      leadsHandled: ws.leads.length,
      inspectionsBooked: ws.bookings.length,
    };
    ws.dailyMetrics = [todayMetric];
    return todayMetric;
  }

  for (const pt of ws.dailyMetrics) {
    if (ledgerByDate.has(pt.date)) {
      pt.currentMonth = ledgerByDate.get(pt.date)!;
    }
  }
  return ws.dailyMetrics[ws.dailyMetrics.length - 1] ?? null;
}

export async function getBootstrapState(workspaceId = 'ws-default'): Promise<RoarkDatabaseState> {
  const store = await readStoreFile();
  const localWs = ensureWorkspace(store, workspaceId);
  if (isSupabaseConfigured()) {
    try {
      const supaState = await fetchSupabaseState(
        workspaceId,
        sanitizeWorkspaceState(localWs, workspaceId),
      );
      if (supaState) return supaState;
    } catch (err) {
      console.error('Supabase bootstrap fallback to local store:', err);
    }
  }
  return sanitizeWorkspaceState(localWs, workspaceId);
}

export async function seedDemoWorkspace(workspaceId: string): Promise<RoarkDatabaseState> {
  return withDbLock(async () => {
    const store = await readStoreFile();
    const existing = ensureWorkspace(store, workspaceId);
    const sample = cloneSampleWorkspace(workspaceId);

    // Keep the operator's real profile & name/company/email intact
    sample.profile = {
      ...sample.profile,
      name: existing.profile.name,
      email: existing.profile.email,
      companyName: existing.profile.companyName,
      roleTitle: existing.profile.roleTitle,
      avatarId: existing.profile.avatarId,
    };
    sample.storageMode = existing.storageMode;
    sample.isSeededSample = true;

    store.workspaces[workspaceId] = sample;
    await writeStoreFile(store);

    if (isSupabaseConfigured()) {
      await seedSupabaseWorkspace(workspaceId, sanitizeWorkspaceState(sample, workspaceId));
    }
    emitRealtimeChange(workspaceId, 'leads', 'seed_demo');
    return getBootstrapState(workspaceId);
  });
}

export async function createLead(
  workspaceId: string,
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

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.leads.unshift(lead);
    ws.activities.unshift(activity);
    ws.activities = ws.activities.slice(0, 20);
    await writeStoreFile(store);
  });

  await enqueueWorkspaceJob(workspaceId, 'ai_lead_outreach', {
    workspace_id: workspaceId,
    lead_id: lead.id,
    name: lead.name,
    city: lead.city,
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncLeadToSupabase(workspaceId, lead),
      syncActivityToSupabase(workspaceId, activity),
      enqueueSupabaseJob('ai_lead_outreach', {
        workspace_id: workspaceId,
        lead_id: lead.id,
        name: lead.name,
        city: lead.city,
      }),
    ]);
  }
  emitRealtimeChange(workspaceId, 'leads', 'insert');
  return { lead, state: await getBootstrapState(workspaceId) };
}

export async function updateLeadStage(
  workspaceId: string,
  leadId: string,
  nextStage: PipelineStage,
): Promise<RoarkDatabaseState> {
  return updateLeadDetails(workspaceId, leadId, { stage: nextStage });
}

export async function updateLeadDetails(
  workspaceId: string,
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
): Promise<RoarkDatabaseState> {
  const currentState = await getBootstrapState(workspaceId);
  const lead = currentState.leads.find((l) => l.id === leadId);
  if (!lead) {
    throw new Error('Lead not found');
  }

  const previousStage = lead.stage;
  if (typeof updates.name === 'string' && updates.name.trim()) lead.name = updates.name.trim();
  if (typeof updates.phone === 'string') lead.phone = updates.phone.trim();
  if (typeof updates.email === 'string') lead.email = updates.email.trim();
  if (typeof updates.address === 'string' && updates.address.trim()) {
    lead.address = updates.address.trim();
  }
  if (typeof updates.city === 'string' && updates.city.trim()) lead.city = updates.city.trim();
  if (typeof updates.jobValue === 'number' && updates.jobValue >= 0) {
    lead.jobValue = Math.round(updates.jobValue);
  }
  if (typeof updates.roarkScore === 'number') {
    lead.roarkScore = Math.min(100, Math.max(1, Math.round(updates.roarkScore)));
  }
  if (updates.source) lead.source = updates.source;
  if (typeof updates.roofSummary === 'string') lead.roofSummary = updates.roofSummary.trim();
  if (typeof updates.insuranceCarrier === 'string') {
    lead.insuranceCarrier = updates.insuranceCarrier.trim();
  }
  if (typeof updates.assignedRep === 'string' && updates.assignedRep.trim()) {
    lead.assignedRep = updates.assignedRep.trim();
  }
  if (updates.stage) {
    lead.stage = updates.stage;
    if (updates.stage === 'Closed' && lead.roarkScore < 95) {
      lead.roarkScore = 97;
    }
  }
  lead.lastTouch = 'Just now';

  const nextStage = lead.stage;
  let syncedLedgerRow: RevenueLedgerRow | null = null;
  let updatedBucket: DailyRevenuePoint | null = null;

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
      existingRow.leadName = lead.name;
      existingRow.city = lead.city;
      existingRow.roofNotes = lead.roofSummary;
      syncedLedgerRow = existingRow;
    } else {
      const fee = Math.max(299, Math.round(lead.jobValue * 0.02));
      const bookedDate = currentState.dailyMetrics.length > 0 ? '2026-12-12' : getTodayIso();
      const newLedgerRow: RevenueLedgerRow = {
        id: `led-${Date.now()}`,
        leadId: lead.id,
        leadName: lead.name,
        city: lead.city,
        originalStatus: 'Pipeline Active',
        aiCallDate: bookedDate,
        bookedDate,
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
      } else {
        updatedBucket = {
          day: formatDayShort(bookedDate),
          date: bookedDate,
          currentMonth: lead.jobValue,
          lastMonth: 0,
          leadsHandled: currentState.leads.length,
          inspectionsBooked: 1,
        };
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

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const idx = ws.leads.findIndex((l) => l.id === leadId);
    if (idx >= 0) ws.leads[idx] = lead;

    if (syncedLedgerRow) {
      const lIdx = ws.ledger.findIndex((r) => r.id === syncedLedgerRow!.id);
      if (lIdx >= 0) ws.ledger[lIdx] = syncedLedgerRow;
      else ws.ledger.unshift(syncedLedgerRow);
    }
    if (updatedBucket) {
      const dIdx = ws.dailyMetrics.findIndex((d) => d.date === updatedBucket!.date);
      if (dIdx >= 0) ws.dailyMetrics[dIdx] = updatedBucket;
      else ws.dailyMetrics.push(updatedBucket);
    }
    if (newActivity) {
      ws.activities.unshift(newActivity);
      ws.activities = ws.activities.slice(0, 20);
    }
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncLeadToSupabase(workspaceId, lead),
      syncedLedgerRow ? syncLedgerRowToSupabase(workspaceId, syncedLedgerRow) : Promise.resolve(),
      updatedBucket ? syncDailyMetricToSupabase(workspaceId, updatedBucket) : Promise.resolve(),
      newActivity ? syncActivityToSupabase(workspaceId, newActivity) : Promise.resolve(),
    ]);
  }
  emitRealtimeChange(workspaceId, 'leads', 'update');
  return getBootstrapState(workspaceId);
}

export async function deleteLead(
  workspaceId: string,
  leadId: string,
): Promise<RoarkDatabaseState> {
  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const before = ws.leads.length;
    ws.leads = ws.leads.filter((l) => l.id !== leadId);
    if (ws.leads.length === before && !isSupabaseConfigured()) {
      throw new Error('Lead not found');
    }
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await deleteLeadFromSupabase(workspaceId, leadId);
  }
  emitRealtimeChange(workspaceId, 'leads', 'delete');
  return getBootstrapState(workspaceId);
}

export async function convertLeadToBooking(
  workspaceId: string,
  leadId: string,
  input: {
    date: string;
    timeSlot: string;
    inspectorName: string;
    inspectionType: BookingRecord['inspectionType'];
    notes?: string;
  },
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const lead = state.leads.find((l) => l.id === leadId);
  if (!lead) throw new Error('Lead not found');

  await createBooking(workspaceId, {
    leadId: lead.id,
    homeownerName: lead.name,
    address: lead.address,
    city: lead.city,
    date: input.date,
    timeSlot: input.timeSlot,
    inspectorName: input.inspectorName || lead.assignedRep,
    inspectionType: input.inspectionType,
    estimatedValue: lead.jobValue,
    status: 'Confirmed',
    notes: input.notes ?? lead.roofSummary,
  });

  return updateLeadStage(workspaceId, leadId, 'Booked');
}

export async function createClientRecord(
  workspaceId: string,
  input: Omit<ClientRecord, 'id'>,
): Promise<RoarkDatabaseState> {
  const client: ClientRecord = { ...input, id: `cli-${Date.now()}` };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.clients.unshift(client);
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncClientToSupabase(workspaceId, client);
  }
  emitRealtimeChange(workspaceId, 'clients', 'insert');
  return getBootstrapState(workspaceId);
}

export async function updateClientRecord(
  workspaceId: string,
  clientId: string,
  updates: Partial<Omit<ClientRecord, 'id'>>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const existing = state.clients.find((c) => c.id === clientId);
  if (!existing) throw new Error('Client not found');

  const updated: ClientRecord = {
    ...existing,
    ...updates,
    id: clientId,
  };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const idx = ws.clients.findIndex((c) => c.id === clientId);
    if (idx >= 0) ws.clients[idx] = updated;
    else ws.clients.unshift(updated);
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncClientToSupabase(workspaceId, updated);
  }
  emitRealtimeChange(workspaceId, 'clients', 'update');
  return getBootstrapState(workspaceId);
}

export async function deleteClientRecord(
  workspaceId: string,
  clientId: string,
): Promise<RoarkDatabaseState> {
  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const before = ws.clients.length;
    ws.clients = ws.clients.filter((c) => c.id !== clientId);
    if (ws.clients.length === before && !isSupabaseConfigured()) throw new Error('Client not found');
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await deleteClientFromSupabase(workspaceId, clientId);
  }
  emitRealtimeChange(workspaceId, 'clients', 'delete');
  return getBootstrapState(workspaceId);
}

export async function createBooking(
  workspaceId: string,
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

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.bookings.unshift(booking);
    ws.activities.unshift(activity);
    ws.activities = ws.activities.slice(0, 20);
    await writeStoreFile(store);
  });

  await enqueueWorkspaceJob(workspaceId, 'booking_confirmation_sms', {
    workspace_id: workspaceId,
    booking_id: booking.id,
    homeowner: booking.homeownerName,
    date: booking.date,
    time_slot: booking.timeSlot,
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncBookingsToSupabase(workspaceId, [booking]),
      syncActivityToSupabase(workspaceId, activity),
      enqueueSupabaseJob('booking_confirmation_sms', {
        workspace_id: workspaceId,
        booking_id: booking.id,
        homeowner: booking.homeownerName,
        date: booking.date,
        time_slot: booking.timeSlot,
      }),
    ]);
  }
  emitRealtimeChange(workspaceId, 'bookings', 'insert');
  return getBootstrapState(workspaceId);
}

export async function updateBookingStatus(
  workspaceId: string,
  bookingId: string,
  status: BookingRecord['status'],
): Promise<RoarkDatabaseState> {
  return updateBooking(workspaceId, bookingId, { status });
}

export async function updateBooking(
  workspaceId: string,
  bookingId: string,
  updates: Partial<Pick<BookingRecord, 'status' | 'date' | 'timeSlot' | 'inspectorName' | 'notes'>>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const target = state.bookings.find((b) => b.id === bookingId);
  if (!target) throw new Error('Booking not found');
  if (updates.status) target.status = updates.status;
  if (updates.date) target.date = updates.date;
  if (updates.timeSlot) target.timeSlot = updates.timeSlot;
  if (updates.inspectorName) target.inspectorName = updates.inspectorName;
  if (typeof updates.notes === 'string') target.notes = updates.notes;

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const idx = ws.bookings.findIndex((b) => b.id === bookingId);
    if (idx >= 0) ws.bookings[idx] = target;
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncBookingsToSupabase(workspaceId, [target]);
  }
  emitRealtimeChange(workspaceId, 'bookings', 'update');
  return getBootstrapState(workspaceId);
}

export async function bulkUpdateBookings(
  workspaceId: string,
  bookingIds: string[],
  updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const idSet = new Set(bookingIds);
  const updatedRows: BookingRecord[] = [];
  for (const booking of state.bookings) {
    if (!idSet.has(booking.id)) continue;
    if (updates.status) booking.status = updates.status;
    if (updates.inspectorName) booking.inspectorName = updates.inspectorName;
    updatedRows.push(booking);
  }

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    for (const booking of ws.bookings) {
      if (!idSet.has(booking.id)) continue;
      if (updates.status) booking.status = updates.status;
      if (updates.inspectorName) booking.inspectorName = updates.inspectorName;
    }
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncBookingsToSupabase(workspaceId, updatedRows);
  }
  emitRealtimeChange(workspaceId, 'bookings', 'bulk_update');
  return getBootstrapState(workspaceId);
}

export async function deleteBooking(
  workspaceId: string,
  bookingId: string,
): Promise<RoarkDatabaseState> {
  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const before = ws.bookings.length;
    ws.bookings = ws.bookings.filter((b) => b.id !== bookingId);
    if (ws.bookings.length === before && !isSupabaseConfigured()) throw new Error('Booking not found');
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await deleteBookingFromSupabase(workspaceId, bookingId);
  }
  emitRealtimeChange(workspaceId, 'bookings', 'delete');
  return getBootstrapState(workspaceId);
}

export async function createUniboxThread(
  workspaceId: string,
  input: {
    leadName: string;
    address: string;
    city: string;
    channel: UniboxMessage['channel'];
    jobValue?: number;
    initialMessage: string;
    stage?: PipelineStage;
  },
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const thread: UniboxThread = {
    id: `th-${Date.now()}`,
    leadName: input.leadName.trim(),
    address: input.address.trim() || 'Property on file',
    city: input.city.trim() || 'Local Market',
    stage: input.stage || 'AI Outbound',
    roarkScore: 84,
    jobValue: Number(input.jobValue) || 24000,
    channel: input.channel,
    unread: false,
    aiSummary: `Active ${input.channel} outreach started with ${input.leadName.trim()}.`,
    updatedAt: 'Just now',
    messages: [
      {
        id: `msg-${Date.now()}`,
        sender: 'Rep',
        senderName: state.profile.name,
        channel: input.channel,
        body: input.initialMessage.trim(),
        timestamp: 'Just now',
      },
    ],
  };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.threads.unshift(thread);
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncThreadToSupabase(workspaceId, thread);
  }
  emitRealtimeChange(workspaceId, 'unibox_threads', 'insert');
  return getBootstrapState(workspaceId);
}

export async function appendThreadMessage(
  workspaceId: string,
  threadId: string,
  body: string,
  channel: UniboxMessage['channel'],
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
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

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const localThread = ws.threads.find((t) => t.id === threadId);
    if (localThread) {
      localThread.messages.push(msg);
      localThread.unread = false;
      localThread.updatedAt = 'Just now';
    }
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncThreadToSupabase(workspaceId, thread);
  }
  emitRealtimeChange(workspaceId, 'unibox_threads', 'update');
  return getBootstrapState(workspaceId);
}

export async function markThreadRead(
  workspaceId: string,
  threadId: string,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const thread = state.threads.find((t) => t.id === threadId);
  if (!thread) return state;
  thread.unread = false;

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const localThread = ws.threads.find((t) => t.id === threadId);
    if (localThread) localThread.unread = false;
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncThreadToSupabase(workspaceId, thread);
  }
  emitRealtimeChange(workspaceId, 'unibox_threads', 'read');
  return getBootstrapState(workspaceId);
}

export async function draftThreadAiReply(
  workspaceId: string,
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
      workspace_id: workspaceId,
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

  const state = await getBootstrapState(workspaceId);
  const thread = state.threads.find((t) => t.id === threadId);
  if (!thread) throw new Error('Conversation thread not found.');

  const semantic = await semanticSearchLeads(
    workspaceId,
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

export async function upsertLedgerRow(
  workspaceId: string,
  input: Omit<RevenueLedgerRow, 'id'> & { id?: string },
): Promise<RoarkDatabaseState> {
  const row: RevenueLedgerRow = {
    ...input,
    id: input.id || `led-${Date.now()}`,
  };

  let metric: DailyRevenuePoint | null = null;
  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const idx = ws.ledger.findIndex((r) => r.id === row.id);
    if (idx >= 0) {
      ws.ledger[idx] = row;
    } else {
      ws.ledger.unshift(row);
    }
    metric = syncDailyMetricsFromWorkspace(ws);
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncLedgerRowToSupabase(workspaceId, row);
    if (metric) {
      await syncDailyMetricToSupabase(workspaceId, metric);
    }
  }
  emitRealtimeChange(workspaceId, 'revenue_ledger', 'upsert');
  return getBootstrapState(workspaceId);
}

export async function deleteLedgerRow(
  workspaceId: string,
  rowId: string,
): Promise<RoarkDatabaseState> {
  let metric: DailyRevenuePoint | null = null;
  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const before = ws.ledger.length;
    ws.ledger = ws.ledger.filter((r) => r.id !== rowId);
    if (ws.ledger.length === before && !isSupabaseConfigured()) throw new Error('Ledger entry not found');
    metric = syncDailyMetricsFromWorkspace(ws);
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await deleteLedgerRowFromSupabase(workspaceId, rowId);
    if (metric) {
      await syncDailyMetricToSupabase(workspaceId, metric);
    }
  }
  emitRealtimeChange(workspaceId, 'revenue_ledger', 'delete');
  return getBootstrapState(workspaceId);
}

export async function triggerAiFollowup(workspaceId: string): Promise<RoarkDatabaseState> {
  if (isSupabaseConfigured()) {
    const edgeRes = await invokeSupabaseEdgeFunction('roark-ai-engine', {
      action: 'ai_followup',
      workspace_id: workspaceId,
    });
    if (edgeRes.invokedRemote) {
      emitRealtimeChange(workspaceId, 'leads', 'ai_followup');
      return getBootstrapState(workspaceId);
    }
  }

  const state = await getBootstrapState(workspaceId);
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

    await withDbLock(async () => {
      const store = await readStoreFile();
      const ws = ensureWorkspace(store, workspaceId);
      const localTarget = ws.leads.find((l) => l.id === target.id);
      if (localTarget) {
        localTarget.stage = target.stage;
        localTarget.lastTouch = target.lastTouch;
        localTarget.roarkScore = target.roarkScore;
      }
      ws.activities.unshift(activity);
      ws.activities = ws.activities.slice(0, 20);
      await writeStoreFile(store);
    });

    if (isSupabaseConfigured()) {
      await Promise.all([
        syncLeadToSupabase(workspaceId, target),
        syncActivityToSupabase(workspaceId, activity),
        invokeSupabaseEdgeFunction('roark-lead-dispatcher', {
          action: 'index_and_dispatch',
          workspace_id: workspaceId,
          lead_id: target.id,
        }),
      ]);
    }
    emitRealtimeChange(workspaceId, 'leads', 'ai_followup');
    return getBootstrapState(workspaceId);
  }
  return state;
}

export async function updateProfileSettings(
  workspaceId: string,
  userId: string,
  updates: Partial<UserProfile>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const nextProfile = { ...state.profile, ...updates };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.profile = nextProfile;

    const authUser = store.authUsers.find((u) => u.id === userId);
    if (authUser) {
      if (updates.name) authUser.name = updates.name.trim();
      if (updates.companyName) authUser.companyName = updates.companyName.trim();
      if (updates.roleTitle) authUser.roleTitle = updates.roleTitle.trim();
      if (updates.avatarId) authUser.avatarId = updates.avatarId;
      if (updates.email && isValidEmail(updates.email)) {
        authUser.email = normalizeEmail(updates.email);
      }
    }
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncWorkspaceSettingsToSupabase(workspaceId, nextProfile, state.billing),
      upsertSupabaseOperatorProfile({
        id: userId,
        workspaceId,
        email: nextProfile.email,
        fullName: nextProfile.name,
        companyName: nextProfile.companyName,
        roleTitle: nextProfile.roleTitle,
        avatarId: nextProfile.avatarId,
        authProvider: 'email',
      }),
    ]);
  }
  emitRealtimeChange(workspaceId, 'workspace_settings', 'update');
  return getBootstrapState(workspaceId);
}

export async function toggleIntegration(
  workspaceId: string,
  integrationId: string,
  connected: boolean,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const item = state.integrations.find((i) => i.id === integrationId);
  if (!item) throw new Error('Integration not found');

  const liveRecordCount = state.leads.length + state.clients.length + state.bookings.length;
  item.connected = connected;
  item.lastSync = connected ? 'Just now' : 'Disconnected';
  item.syncedRecords = connected ? liveRecordCount : item.syncedRecords;
  if (connected && !item.webhookUrl) {
    item.webhookUrl = `/api/webhooks/roark/${item.id}`;
  }

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const localItem = ws.integrations.find((i) => i.id === integrationId);
    if (localItem) Object.assign(localItem, item);
    await writeStoreFile(store);
  });

  await enqueueWorkspaceJob(workspaceId, 'crm_integration_sync', {
    workspace_id: workspaceId,
    integration_id: item.id,
    connected,
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncIntegrationToSupabase(workspaceId, item),
      enqueueSupabaseJob('crm_integration_sync', {
        workspace_id: workspaceId,
        integration_id: item.id,
        connected,
      }),
    ]);
  }
  emitRealtimeChange(workspaceId, 'integrations', 'update');
  return getBootstrapState(workspaceId);
}

export async function syncIntegrationNow(
  workspaceId: string,
  integrationId: string,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const item = state.integrations.find((i) => i.id === integrationId);
  if (!item) throw new Error('Integration not found');

  const liveRecordCount = state.leads.length + state.clients.length + state.bookings.length;
  item.connected = true;
  item.lastSync = 'Just now';
  item.syncedRecords = liveRecordCount;
  if (!item.webhookUrl) {
    item.webhookUrl = `/api/webhooks/roark/${item.id}`;
  }

  const activity: ActivityEvent = {
    id: `act-${Date.now()}`,
    message: `Synced ${liveRecordCount} records with ${item.name}`,
    city: state.profile.companyName,
    category: 'estimate',
    timestampLabel: 'Just now',
    createdAt: new Date().toISOString(),
  };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const localItem = ws.integrations.find((i) => i.id === integrationId);
    if (localItem) Object.assign(localItem, item);
    ws.activities.unshift(activity);
    ws.activities = ws.activities.slice(0, 20);
    await writeStoreFile(store);
  });

  await enqueueWorkspaceJob(workspaceId, 'crm_integration_sync', {
    workspace_id: workspaceId,
    integration_id: item.id,
    manual_sync: true,
    record_count: liveRecordCount,
  });
  await processWorkspaceQueue(workspaceId, 5);

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncIntegrationToSupabase(workspaceId, item),
      syncActivityToSupabase(workspaceId, activity),
      enqueueSupabaseJob('crm_integration_sync', {
        workspace_id: workspaceId,
        integration_id: item.id,
        manual_sync: true,
        record_count: liveRecordCount,
      }),
    ]);
  }
  emitRealtimeChange(workspaceId, 'integrations', 'sync');
  return getBootstrapState(workspaceId);
}

export async function upsertTeamMember(
  workspaceId: string,
  member: Omit<TeamMember, 'id'> & { id?: string },
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  let saved: TeamMember;
  const nextTeam = [...state.team];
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

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.team = nextTeam;
    ws.billing = nextBilling;
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      syncTeamMemberToSupabase(workspaceId, saved),
      syncWorkspaceSettingsToSupabase(workspaceId, state.profile, nextBilling),
    ]);
  }
  emitRealtimeChange(workspaceId, 'team_members', 'upsert');
  return getBootstrapState(workspaceId);
}

export async function removeTeamMember(
  workspaceId: string,
  memberId: string,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const nextTeam = state.team.filter((m) => m.id !== memberId);
  const nextBilling = { ...state.billing, seatsUsed: nextTeam.length };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.team = nextTeam;
    ws.billing = nextBilling;
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await Promise.all([
      deleteTeamMemberFromSupabase(workspaceId, memberId),
      syncWorkspaceSettingsToSupabase(workspaceId, state.profile, nextBilling),
    ]);
  }
  emitRealtimeChange(workspaceId, 'team_members', 'delete');
  return getBootstrapState(workspaceId);
}

export async function updateBillingSettings(
  workspaceId: string,
  updates: Partial<BillingState>,
): Promise<RoarkDatabaseState> {
  const state = await getBootstrapState(workspaceId);
  const nextBilling = { ...state.billing, ...updates };

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.billing = nextBilling;
    await writeStoreFile(store);
  });

  if (isSupabaseConfigured()) {
    await syncWorkspaceSettingsToSupabase(workspaceId, state.profile, nextBilling);
  }
  emitRealtimeChange(workspaceId, 'workspace_settings', 'update');
  return getBootstrapState(workspaceId);
}

// Supabase Storage + Local Confined Fallback
export async function listWorkspaceDocuments(
  workspaceId: string,
  filter?: {
    clientId?: string;
    bookingId?: string;
    leadId?: string;
  },
): Promise<RoofDocumentRecord[]> {
  if (isSupabaseConfigured()) {
    const remote = await listRoofDocumentsFromSupabase(workspaceId, filter);
    if (remote) return remote;
  }

  const store = await readStoreFile();
  const ws = ensureWorkspace(store, workspaceId);
  return (ws.documents ?? []).filter((doc) => {
    if (filter?.clientId && doc.clientId !== filter.clientId) return false;
    if (filter?.bookingId && doc.bookingId !== filter.bookingId) return false;
    if (filter?.leadId && doc.leadId !== filter.leadId) return false;
    return true;
  });
}

export async function uploadWorkspaceDocument(
  workspaceId: string,
  input: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    category: RoofDocumentCategory;
    uploadedBy: string;
    clientId?: string;
    bookingId?: string;
    leadId?: string;
  },
): Promise<RoofDocumentRecord> {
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
      workspaceId,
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
        workspace_id: workspaceId,
        doc_id: remoteRecord.id,
        file_name: remoteRecord.fileName,
        category: remoteRecord.category,
        lead_id: remoteRecord.leadId ?? null,
      });
      emitRealtimeChange(workspaceId, 'roof_documents', 'insert');
      return remoteRecord;
    }
  }

  const safeWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '');
  const folder = input.clientId
    ? `${safeWs}/clients/${input.clientId.replace(/[^a-zA-Z0-9_-]/g, '')}`
    : input.bookingId
      ? `${safeWs}/bookings/${input.bookingId.replace(/[^a-zA-Z0-9_-]/g, '')}`
      : `${safeWs}/workspace`;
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

  return withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.documents = [record, ...(ws.documents ?? [])];
    await writeStoreFile(store);
    emitRealtimeChange(workspaceId, 'roof_documents', 'insert');
    return record;
  });
}

export async function getWorkspaceDocumentDownload(
  workspaceId: string,
  docId: string,
): Promise<{
  record: RoofDocumentRecord;
  signedUrl?: string;
  localFilePath?: string;
} | null> {
  const docs = await listWorkspaceDocuments(workspaceId);
  const record = docs.find((d) => d.id === docId);
  if (!record) return null;

  if (isSupabaseConfigured()) {
    const edgeRes = await invokeSupabaseEdgeFunction('roark-ai-engine', {
      action: 'storage_signed_url',
      workspace_id: workspaceId,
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

export async function deleteWorkspaceDocument(
  workspaceId: string,
  docId: string,
): Promise<void> {
  if (isSupabaseConfigured()) {
    const deleted = await deleteRoofDocumentFromSupabase(workspaceId, docId);
    if (deleted) {
      emitRealtimeChange(workspaceId, 'roof_documents', 'delete');
      return;
    }
  }

  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    const target = (ws.documents ?? []).find((d) => d.id === docId);
    if (target) {
      try {
        const fullPath = resolveConfinedStoragePath(LOCAL_STORAGE_DIR, target.storagePath);
        await fs.unlink(fullPath);
      } catch {
        // Ignore if file already missing on disk
      }
    }
    ws.documents = (ws.documents ?? []).filter((d) => d.id !== docId);
    await writeStoreFile(store);
    emitRealtimeChange(workspaceId, 'roof_documents', 'delete');
  });
}

// Auth Operations (Multi-Tenant Supabase Auth Primary + Local Fallback)
export async function hasRegisteredAccounts(): Promise<boolean> {
  if (isSupabaseConfigured()) {
    const count = await countSupabaseOperators();
    if (count !== null && count > 0) return true;
  }
  const store = await readStoreFile();
  return store.authUsers.length > 0;
}

export async function findAuthUserById(userId: string): Promise<AuthUser | null> {
  if (isSupabaseConfigured()) {
    const profile = await fetchSupabaseOperatorProfile(userId);
    if (profile) return profile;
  }
  const store = await readStoreFile();
  const match = store.authUsers.find((u) => u.id === userId);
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

  const store = await readStoreFile();
  if (!isSupabaseConfigured() && store.authUsers.some((u) => normalizeEmail(u.email) === email)) {
    throw new Error('CONFLICT:An account with this work email already exists.');
  }

  const workspaceId = `ws-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const avatarOptions = ['zoia', 'derek', 'hannah', 'mateo'];
  const avatarId = avatarOptions[store.authUsers.length % avatarOptions.length] ?? 'zoia';

  const supaSync = await syncSupabaseAuthSignup({
    workspaceId,
    email,
    password: input.password,
    name,
    companyName,
    roleTitle,
    avatarId,
  });

  const newUser: StoredAuthUser = {
    id: supaSync.supabaseUserId || `usr-${crypto.randomUUID()}`,
    workspaceId,
    name,
    email,
    companyName,
    roleTitle,
    avatarId,
    authProvider: 'email',
    passwordHash: hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };

  const freshWorkspace = createFreshWorkspaceData({
    workspaceId,
    name: newUser.name,
    email: newUser.email,
    companyName: newUser.companyName,
    roleTitle: newUser.roleTitle,
    avatarId: newUser.avatarId,
  });

  await withDbLock(async () => {
    const latest = await readStoreFile();
    latest.authUsers = [newUser, ...latest.authUsers.filter((u) => normalizeEmail(u.email) !== email)];
    latest.workspaces[workspaceId] = freshWorkspace;
    await writeStoreFile(latest);
  });

  if (isSupabaseConfigured()) {
    await seedSupabaseWorkspace(workspaceId, sanitizeWorkspaceState(freshWorkspace, workspaceId));
  }

  return { user: toPublicAuthUser(newUser), state: await getBootstrapState(workspaceId) };
}

export async function authenticateAuthUser(input: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; state: RoarkDatabaseState } | null> {
  const email = normalizeEmail(input.email);
  if (!email || !input.password) return null;

  const store = await readStoreFile();

  if (isSupabaseConfigured()) {
    const supaUser = await verifySupabasePasswordSignIn(email, input.password);
    if (supaUser) {
      const publicUser: AuthUser = {
        id: supaUser.id,
        workspaceId: supaUser.workspaceId,
        name: supaUser.name || email.split('@')[0],
        email,
        companyName: supaUser.companyName || 'Roark Roofing Workspace',
        roleTitle: supaUser.roleTitle || 'VP of Operations',
        avatarId: supaUser.avatarId || 'zoia',
        authProvider: 'email',
      };
      ensureWorkspace(store, publicUser.workspaceId);
      await writeStoreFile(store);
      return { user: publicUser, state: await getBootstrapState(publicUser.workspaceId) };
    }
  }

  const match = store.authUsers.find((u) => normalizeEmail(u.email) === email);
  if (match && verifyPassword(input.password, match.passwordHash)) {
    const workspaceId = match.workspaceId || 'ws-default';
    return {
      user: toPublicAuthUser({ ...match, workspaceId }),
      state: await getBootstrapState(workspaceId),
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

  const store = await readStoreFile();
  let existing = store.authUsers.find((u) => normalizeEmail(u.email) === email);
  let workspaceId = existing?.workspaceId;

  if (existing) {
    if (input.supabaseUserId) existing.id = input.supabaseUserId;
    existing.name = input.name.trim() || existing.name;
    existing.authProvider = 'google';
    if (input.googleSub) existing.googleSub = input.googleSub;
    workspaceId = existing.workspaceId || `ws-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    existing.workspaceId = workspaceId;
  } else {
    workspaceId = `ws-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const avatarOptions = ['zoia', 'derek', 'hannah', 'mateo'];
    const avatarId = avatarOptions[store.authUsers.length % avatarOptions.length] ?? 'zoia';
    existing = {
      id: input.supabaseUserId || `usr-${crypto.randomUUID()}`,
      workspaceId,
      name: input.name.trim() || email.split('@')[0],
      email,
      companyName: `${(input.name.trim() || email.split('@')[0]).split(' ')[0]} Roofing Workspace`,
      roleTitle: 'VP of Operations',
      avatarId,
      authProvider: 'google',
      googleSub: input.googleSub,
      passwordHash: '',
      createdAt: new Date().toISOString(),
    };
    store.authUsers = [existing, ...store.authUsers];
    store.workspaces[workspaceId] = createFreshWorkspaceData({
      workspaceId,
      name: existing.name,
      email: existing.email,
      companyName: existing.companyName,
      roleTitle: existing.roleTitle,
      avatarId: existing.avatarId,
    });
  }

  const ws = ensureWorkspace(store, workspaceId);
  await writeStoreFile(store);

  if (isSupabaseConfigured()) {
    await Promise.all([
      upsertSupabaseOperatorProfile({
        id: existing.id,
        workspaceId,
        email: existing.email,
        fullName: existing.name,
        companyName: existing.companyName,
        roleTitle: existing.roleTitle,
        avatarId: existing.avatarId,
        authProvider: 'google',
        googleSub: existing.googleSub,
      }),
      seedSupabaseWorkspace(workspaceId, sanitizeWorkspaceState(ws, workspaceId)),
    ]);
  }

  return {
    user: toPublicAuthUser(existing),
    state: await getBootstrapState(workspaceId),
  };
}

export async function requestPasswordReset(
  emailInput: string,
  redirectTo: string,
): Promise<{ ok: boolean; delivery: 'email' | 'unavailable'; message: string }> {
  const email = normalizeEmail(emailInput);
  if (!isValidEmail(email)) {
    throw new Error('VALIDATION:Enter a valid work email address.');
  }

  if (isSupabaseConfigured()) {
    const res = await requestSupabasePasswordReset(email, redirectTo);
    if (!res.sent) {
      return {
        ok: false,
        delivery: 'unavailable',
        message: res.error || 'Unable to send password recovery email right now.',
      };
    }
    return {
      ok: true,
      delivery: 'email',
      message: 'If an account exists for that email, a password reset link has been sent.',
    };
  }

  return {
    ok: false,
    delivery: 'unavailable',
    message:
      'Password reset emails send automatically when Supabase Auth SMTP is enabled. Sign in with Google or update your password from Settings > Profile once signed in.',
  };
}

export async function changeAuthPassword(
  workspaceId: string,
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<RoarkDatabaseState> {
  if (!evaluatePasswordStrength(newPassword).isAcceptable) {
    throw new Error(
      'VALIDATION:New password must be at least 8 characters and include uppercase, lowercase, and a number.',
    );
  }

  const store = await readStoreFile();
  const target = store.authUsers.find((u) => u.id === userId);
  if (target && target.passwordHash && !verifyPassword(currentPassword, target.passwordHash)) {
    throw new Error('INVALID_CURRENT:Current password is incorrect.');
  }

  if (isSupabaseConfigured()) {
    await updateSupabaseAuthPassword(userId, newPassword);
  } else if (!target) {
    throw new Error('NOT_FOUND:Operator account not found.');
  }

  const ws = ensureWorkspace(store, workspaceId);
  if (target) {
    target.passwordHash = hashPassword(newPassword);
  }
  ws.profile.passwordLastChanged = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  await writeStoreFile(store);
  await syncWorkspaceSettingsToSupabase(workspaceId, ws.profile, ws.billing);
  return getBootstrapState(workspaceId);
}

export async function searchWorkspaceLeadsSemantic(
  workspaceId: string,
  query: string,
  limit = 8,
): Promise<{ engine: 'supabase-pgvector' | 'local-vector'; matches: SemanticLeadMatch[] }> {
  const state = await getBootstrapState(workspaceId);
  return semanticSearchLeads(workspaceId, query, state.leads, limit);
}

export async function enqueueWorkspaceJob(
  workspaceId: string,
  jobType: string,
  payload: Record<string, unknown>,
  delaySeconds = 0,
): Promise<BackendJobRecord> {
  const now = Date.now();
  const scheduledFor = new Date(now + Math.max(0, delaySeconds) * 1000).toISOString();
  const enrichedPayload = { workspace_id: workspaceId, ...payload };
  const remoteId = await enqueueSupabaseJob(jobType, enrichedPayload, delaySeconds);

  const job: BackendJobRecord = {
    id: remoteId || `job-${crypto.randomUUID()}`,
    jobType,
    payload: enrichedPayload,
    status: 'queued',
    attempts: 0,
    scheduledFor,
    createdAt: new Date(now).toISOString(),
  };

  if (!isSupabaseConfigured()) {
    await withDbLock(async () => {
      const store = await readStoreFile();
      const ws = ensureWorkspace(store, workspaceId);
      ws.backendJobs = [job, ...(ws.backendJobs ?? [])].slice(0, 100);
      await writeStoreFile(store);
    });
  }
  return job;
}

export async function getQueueSnapshot(workspaceId: string): Promise<{
  jobs: BackendJobRecord[];
  lastCronRunAt: string | null;
}> {
  const store = await readStoreFile();
  const ws = ensureWorkspace(store, workspaceId);
  if (isSupabaseConfigured()) {
    const supaJobs = await listSupabaseQueueJobs();
    if (supaJobs) {
      const filtered = supaJobs.filter(
        (j) => !j.payload?.workspace_id || j.payload.workspace_id === workspaceId,
      );
      return {
        jobs: filtered,
        lastCronRunAt: ws.lastCronRunAt ?? null,
      };
    }
  }
  return {
    jobs: (ws.backendJobs ?? []).slice(0, 50),
    lastCronRunAt: ws.lastCronRunAt ?? null,
  };
}

export async function processWorkspaceQueue(
  workspaceId?: string,
  batchSize = 10,
): Promise<{
  processedCount: number;
  remoteInvoked: boolean;
  jobs: BackendJobRecord[];
}> {
  const remoteResult = await invokeSupabaseEdgeFunction('roark-queue-worker', {
    workspace_id: workspaceId,
    batchSize,
  });
  if (remoteResult.invokedRemote && workspaceId) {
    const snapshot = await getQueueSnapshot(workspaceId);
    const remoteData = (remoteResult.data ?? {}) as { processedCount?: number };
    return {
      processedCount: Number(remoteData.processedCount ?? 0),
      remoteInvoked: true,
      jobs: snapshot.jobs.slice(0, 25),
    };
  }

  return withDbLock(async () => {
    const store = await readStoreFile();
    const now = Date.now();
    let processedCount = 0;
    const targetIds = workspaceId ? [workspaceId] : Object.keys(store.workspaces);

    for (const wsId of targetIds) {
      const ws = ensureWorkspace(store, wsId);
      const jobs = ws.backendJobs ?? [];
      for (const job of jobs) {
        if (processedCount >= batchSize) break;
        if (job.status !== 'queued') continue;
        if (new Date(job.scheduledFor).getTime() > now) continue;
        job.attempts += 1;
        job.status = 'completed';
        job.completedAt = new Date().toISOString();
        processedCount += 1;
      }
      ws.backendJobs = jobs;
    }

    await writeStoreFile(store);
    const activeJobs = workspaceId ? ensureWorkspace(store, workspaceId).backendJobs ?? [] : [];
    return {
      processedCount,
      remoteInvoked: false,
      jobs: activeJobs.slice(0, 25),
    };
  });
}

export async function triggerWorkspaceCron(workspaceId: string): Promise<{
  lastCronRunAt: string;
  queuedSweeps: number;
  processedJobs: number;
  remoteInvoked: boolean;
}> {
  const remoteResult = await invokeSupabaseEdgeFunction('roark-cron-rollup', {
    workspace_id: workspaceId,
  });
  const state = await getBootstrapState(workspaceId);
  const staleLeads = state.leads
    .filter((l) => l.stage === 'New' || l.stage === 'AI Outbound')
    .slice(0, 3);

  let queuedSweeps = 0;
  if (!remoteResult.invokedRemote) {
    for (const lead of staleLeads) {
      await enqueueWorkspaceJob(workspaceId, 'ai_followup_sweep', {
        lead_id: lead.id,
        stage: lead.stage,
        source: 'cron_rollup',
      });
      queuedSweeps += 1;
    }
  }

  const queueResult = await processWorkspaceQueue(workspaceId, 10);
  const nowIso = new Date().toISOString();
  await withDbLock(async () => {
    const store = await readStoreFile();
    const ws = ensureWorkspace(store, workspaceId);
    ws.lastCronRunAt = nowIso;
    await writeStoreFile(store);
  });

  return {
    lastCronRunAt: nowIso,
    queuedSweeps,
    processedJobs: queueResult.processedCount,
    remoteInvoked: remoteResult.invokedRemote,
  };
}
