import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityEvent,
  BillingState,
  BookingRecord,
  ClientRecord,
  DailyRevenuePoint,
  IntegrationItem,
  Lead,
  RevenueLedgerRow,
  RoarkDatabaseState,
  RoofDocumentCategory,
  RoofDocumentRecord,
  TeamMember,
  UniboxMessage,
  UniboxThread,
  UserProfile,
} from '../types/roark.ts';
import type { AuthProvider, AuthUser } from '../utils/auth.ts';
import { buildDeterministicEmbedding, rankSemanticMatches } from '../utils/vector.ts';

export interface BackendJobRecord {
  id: string;
  jobType: string;
  payload: Record<string, unknown>;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  attempts: number;
  scheduledFor: string;
  completedAt?: string;
  lastError?: string;
  createdAt: string;
}

export interface SemanticLeadMatch {
  leadId: string;
  name: string;
  city: string;
  stage: string;
  jobValue: number;
  roofSummary: string;
  similarity: number;
}

export type EdgeFunctionName =
  | 'roark-ai-engine'
  | 'roark-lead-dispatcher'
  | 'roark-queue-worker'
  | 'roark-cron-rollup';

const ROOF_DOCUMENTS_BUCKET = 'roof-documents';

export function isSupabaseConfigured(): boolean {
  const url = process.env['SUPABASE_URL']?.trim();
  const key =
    process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim() ||
    process.env['SUPABASE_ANON_KEY']?.trim();
  return Boolean(url && key);
}

export function getPublicRealtimeConfig(): {
  realtimeEnabled: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
} {
  const supabaseUrl = process.env['SUPABASE_URL']?.trim() || null;
  const supabaseAnonKey = process.env['SUPABASE_ANON_KEY']?.trim() || null;
  return {
    realtimeEnabled: Boolean(supabaseUrl && supabaseAnonKey),
    supabaseUrl,
    supabaseAnonKey,
  };
}

export function isGoogleDirectOAuthConfigured(): boolean {
  return Boolean(
    process.env['GOOGLE_CLIENT_ID']?.trim() &&
      process.env['GOOGLE_CLIENT_SECRET']?.trim(),
  );
}

export function isGoogleAuthAvailable(): boolean {
  return isSupabaseConfigured() || isGoogleDirectOAuthConfigured();
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL']?.trim();
  const key =
    process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim() ||
    process.env['SUPABASE_ANON_KEY']?.trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getSupabaseAnonClient(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL']?.trim();
  const anonKey =
    process.env['SUPABASE_ANON_KEY']?.trim() ||
    process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim();
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function createMemoryPkceClient(initialEntries: Record<string, string> = {}): {
  client: SupabaseClient | null;
  storageEntries: Record<string, string>;
} {
  const url = process.env['SUPABASE_URL']?.trim();
  const anonKey = process.env['SUPABASE_ANON_KEY']?.trim();
  const storageEntries: Record<string, string> = { ...initialEntries };
  if (!url || !anonKey) return { client: null, storageEntries };

  const client = createClient(url, anonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: (key) => storageEntries[key] ?? null,
        setItem: (key, value) => {
          storageEntries[key] = value;
        },
        removeItem: (key) => {
          delete storageEntries[key];
        },
      },
    },
  });
  return { client, storageEntries };
}

export async function generateEmbedding768(text: string): Promise<number[]> {
  const geminiKey = process.env['GEMINI_API_KEY']?.trim();
  if (geminiKey && geminiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify({
            model: 'models/gemini-embedding-2',
            content: { parts: [{ text }] },
            outputDimensionality: 768,
          }),
        },
      );
      if (resp.ok) {
        const json = (await resp.json()) as { embedding?: { values?: number[] } };
        const values = json.embedding?.values;
        if (Array.isArray(values) && values.length === 768) {
          return values;
        }
      }
    } catch {
      // Deterministic projection keeps indexing reliable offline
    }
  }
  return buildDeterministicEmbedding(text);
}

export async function countSupabaseOperators(): Promise<number | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;
  try {
    const { count, error } = await supabase
      .from('operator_profiles')
      .select('id', { count: 'exact', head: true });
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

export async function fetchSupabaseOperatorProfile(userId: string): Promise<AuthUser | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('operator_profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      id: String(data.id),
      workspaceId: String(data.workspace_id || `ws-${String(data.id).replace(/-/g, '')}`),
      name: String(data.full_name),
      email: String(data.email),
      companyName: String(data.company_name),
      roleTitle: String(data.role_title),
      avatarId: String(data.avatar_id || 'zoia'),
      authProvider: (data.auth_provider as AuthProvider) || 'email',
    };
  } catch {
    return null;
  }
}

export async function syncSupabaseAuthSignup(input: {
  workspaceId: string;
  email: string;
  password: string;
  name: string;
  companyName: string;
  roleTitle: string;
  avatarId: string;
}): Promise<{ supabaseUserId?: string }> {
  const admin = getSupabaseAdminClient();
  if (!admin) return {};

  if (process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim()) {
    const { data, error } = await admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: {
        workspace_id: input.workspaceId,
        full_name: input.name,
        company_name: input.companyName,
        role_title: input.roleTitle,
        avatar_id: input.avatarId,
      },
    });
    if (error) {
      if (error.message.toLowerCase().includes('already') || error.message.toLowerCase().includes('exists')) {
        throw new Error('CONFLICT:An account with this work email already exists.');
      }
      throw new Error(error.message);
    }
    if (data.user) {
      await upsertSupabaseOperatorProfile({
        id: data.user.id,
        workspaceId: input.workspaceId,
        email: input.email,
        fullName: input.name,
        companyName: input.companyName,
        roleTitle: input.roleTitle,
        avatarId: input.avatarId,
        authProvider: 'email',
      });
      return { supabaseUserId: data.user.id };
    }
  } else {
    const anon = getSupabaseAnonClient();
    if (anon) {
      const { data, error } = await anon.auth.signUp({
        email: input.email,
        password: input.password,
        options: {
          data: {
            workspace_id: input.workspaceId,
            full_name: input.name,
            company_name: input.companyName,
            role_title: input.roleTitle,
            avatar_id: input.avatarId,
          },
        },
      });
      if (error) {
        if (error.message.toLowerCase().includes('already')) {
          throw new Error('CONFLICT:An account with this work email already exists.');
        }
        throw new Error(error.message);
      }
      if (data.user) {
        await upsertSupabaseOperatorProfile({
          id: data.user.id,
          workspaceId: input.workspaceId,
          email: input.email,
          fullName: input.name,
          companyName: input.companyName,
          roleTitle: input.roleTitle,
          avatarId: input.avatarId,
          authProvider: 'email',
        });
        return { supabaseUserId: data.user.id };
      }
    }
  }
  return {};
}

export async function verifySupabasePasswordSignIn(
  email: string,
  password: string,
): Promise<{
  id: string;
  workspaceId: string;
  email: string;
  name?: string;
  companyName?: string;
  roleTitle?: string;
  avatarId?: string;
} | null> {
  const anon = getSupabaseAnonClient();
  if (!anon) return null;
  try {
    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    if (error || !data.user) return null;
    const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
    const profile = await fetchSupabaseOperatorProfile(data.user.id);
    const workspaceId =
      profile?.workspaceId ||
      (typeof meta['workspace_id'] === 'string' && meta['workspace_id']
        ? meta['workspace_id']
        : `ws-${data.user.id.replace(/-/g, '')}`);
    return {
      id: data.user.id,
      workspaceId,
      email: data.user.email ?? email,
      name: profile?.name || (typeof meta['full_name'] === 'string' ? meta['full_name'] : undefined),
      companyName:
        profile?.companyName ||
        (typeof meta['company_name'] === 'string' ? meta['company_name'] : undefined),
      roleTitle:
        profile?.roleTitle ||
        (typeof meta['role_title'] === 'string' ? meta['role_title'] : undefined),
      avatarId:
        profile?.avatarId ||
        (typeof meta['avatar_id'] === 'string' ? meta['avatar_id'] : undefined),
    };
  } catch {
    return null;
  }
}

export async function requestSupabasePasswordReset(
  email: string,
  redirectTo: string,
): Promise<{ sent: boolean; error?: string }> {
  const anon = getSupabaseAnonClient();
  if (!anon) {
    return { sent: false, error: 'Supabase Auth is not configured in this environment.' };
  }
  const { error } = await anon.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) {
    return { sent: false, error: error.message };
  }
  return { sent: true };
}

export async function updateSupabaseAuthPassword(
  userId: string,
  newPassword: string,
): Promise<boolean> {
  if (!process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim()) return false;
  const admin = getSupabaseAdminClient();
  if (!admin) return false;
  const { error } = await admin.auth.admin.updateUserById(userId, {
    password: newPassword,
  });
  return !error;
}

export async function upsertSupabaseOperatorProfile(profile: {
  id: string;
  workspaceId: string;
  email: string;
  fullName: string;
  companyName: string;
  roleTitle: string;
  avatarId: string;
  authProvider: AuthProvider;
  googleSub?: string;
}): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('workspaces').upsert({
      id: profile.workspaceId,
      name: profile.companyName,
      owner_user_id: profile.id,
    });
    await supabase.from('workspace_members').upsert({
      workspace_id: profile.workspaceId,
      user_id: profile.id,
      role: 'owner',
    });
    await supabase.from('operator_profiles').upsert({
      id: profile.id,
      workspace_id: profile.workspaceId,
      email: profile.email,
      full_name: profile.fullName,
      company_name: profile.companyName,
      role_title: profile.roleTitle,
      avatar_id: profile.avatarId,
      auth_provider: profile.authProvider,
      google_sub: profile.googleSub ?? null,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Supabase operator_profiles upsert skipped:', err);
  }
}

export async function getSupabaseGoogleOAuthUrlWithPkce(
  redirectTo: string,
): Promise<{ url: string; storageEntries: Record<string, string> } | null> {
  const { client, storageEntries } = createMemoryPkceClient();
  if (!client) return null;
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      scopes: 'openid email profile',
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });
  if (error || !data?.url) return null;
  return { url: data.url, storageEntries };
}

export async function exchangeSupabaseGoogleCodeWithPkce(
  code: string,
  storageEntries: Record<string, string> | null,
): Promise<{
  email: string;
  name: string;
  googleSub?: string;
  supabaseUserId: string;
} | null> {
  const { client } = createMemoryPkceClient(storageEntries ?? {});
  if (!client) return null;
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data.user || !data.user.email) return null;
  const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta['full_name'] === 'string' && meta['full_name']) ||
    (typeof meta['name'] === 'string' && meta['name']) ||
    data.user.email.split('@')[0];
  return {
    email: data.user.email,
    name,
    googleSub: typeof meta['sub'] === 'string' ? meta['sub'] : undefined,
    supabaseUserId: data.user.id,
  };
}

export async function seedSupabaseWorkspace(
  workspaceId: string,
  state: RoarkDatabaseState,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  try {
    await supabase.from('workspaces').upsert({
      id: workspaceId,
      name: state.profile.companyName || 'Roark Workspace',
    });

    await Promise.all([
      state.leads.length > 0
        ? supabase.from('leads').upsert(
            state.leads.map((l) => ({
              id: l.id,
              workspace_id: workspaceId,
              name: l.name,
              phone: l.phone,
              email: l.email,
              address: l.address,
              city: l.city,
              job_value: l.jobValue,
              roark_score: l.roarkScore,
              stage: l.stage,
              source: l.source,
              roof_summary: l.roofSummary,
              insurance_carrier: l.insuranceCarrier,
              speed_to_lead_seconds: l.speedToLeadSeconds,
              assigned_rep: l.assignedRep,
              avatar_color: l.avatarColor,
              last_touch: l.lastTouch,
              embedding: buildDeterministicEmbedding(
                `${l.name} ${l.city} ${l.source} ${l.insuranceCarrier} ${l.roofSummary} ${l.stage}`,
              ),
              created_at: l.createdAt,
            })),
          )
        : Promise.resolve(),
      state.clients.length > 0
        ? supabase.from('clients').upsert(
            state.clients.map((c) => ({
              id: c.id,
              workspace_id: workspaceId,
              name: c.name,
              property_address: c.propertyAddress,
              city: c.city,
              phone: c.phone,
              email: c.email,
              roof_type: c.roofType,
              roof_age_years: c.roofAgeYears,
              square_footage: c.squareFootage,
              lifetime_value: c.lifetimeValue,
              claim_status: c.claimStatus,
              carrier: c.carrier,
              last_service_date: c.lastServiceDate,
            })),
          )
        : Promise.resolve(),
      state.bookings.length > 0
        ? supabase.from('bookings').upsert(
            state.bookings.map((b) => ({
              id: b.id,
              workspace_id: workspaceId,
              lead_id: b.leadId ?? null,
              homeowner_name: b.homeownerName,
              address: b.address,
              city: b.city,
              date: b.date,
              time_slot: b.timeSlot,
              inspector_name: b.inspectorName,
              inspection_type: b.inspectionType,
              estimated_value: b.estimatedValue,
              status: b.status,
              notes: b.notes,
            })),
          )
        : Promise.resolve(),
      state.ledger.length > 0
        ? supabase.from('revenue_ledger').upsert(
            state.ledger.map((r) => ({
              id: r.id,
              workspace_id: workspaceId,
              lead_id: r.leadId ?? null,
              lead_name: r.leadName,
              city: r.city,
              original_status: r.originalStatus,
              ai_call_date: r.aiCallDate,
              booked_date: r.bookedDate,
              job_value: r.jobValue,
              roark_fee: r.roarkFee,
              status: r.status,
              lead_source: r.leadSource,
              roof_notes: r.roofNotes,
              is_featured_roi: Boolean(r.isFeaturedRoi),
            })),
          )
        : Promise.resolve(),
      state.threads.length > 0
        ? supabase.from('unibox_threads').upsert(
            state.threads.map((t) => ({
              id: t.id,
              workspace_id: workspaceId,
              lead_name: t.leadName,
              address: t.address,
              city: t.city,
              stage: t.stage,
              roark_score: t.roarkScore,
              job_value: t.jobValue,
              channel: t.channel,
              unread: t.unread,
              ai_summary: t.aiSummary,
              updated_at: t.updatedAt,
              messages: t.messages,
            })),
          )
        : Promise.resolve(),
      state.activities.length > 0
        ? supabase.from('activity_events').upsert(
            state.activities.map((a) => ({
              id: a.id,
              workspace_id: workspaceId,
              message: a.message,
              city: a.city,
              category: a.category,
              timestamp_label: a.timestampLabel,
              created_at: a.createdAt,
              value_delta: a.valueDelta ?? null,
            })),
          )
        : Promise.resolve(),
      state.dailyMetrics.length > 0
        ? supabase.from('daily_metrics').upsert(
            state.dailyMetrics.map((d) => ({
              workspace_id: workspaceId,
              date: d.date,
              day: d.day,
              current_month: d.currentMonth,
              last_month: d.lastMonth,
              leads_handled: d.leadsHandled,
              inspections_booked: d.inspectionsBooked,
            })),
          )
        : Promise.resolve(),
      state.team.length > 0
        ? supabase.from('team_members').upsert(
            state.team.map((m) => ({
              id: m.id,
              workspace_id: workspaceId,
              name: m.name,
              email: m.email,
              role: m.role,
              territory: m.territory,
              active_jobs: m.activeJobs,
              close_rate: m.closeRate,
              status: m.status,
            })),
          )
        : Promise.resolve(),
      state.integrations.length > 0
        ? supabase.from('integrations').upsert(
            state.integrations.map((i) => ({
              id: i.id,
              workspace_id: workspaceId,
              name: i.name,
              category: i.category,
              description: i.description,
              connected: i.connected,
              last_sync: i.lastSync,
              synced_records: i.syncedRecords,
              webhook_url: i.webhookUrl,
            })),
          )
        : Promise.resolve(),
      supabase.from('workspace_settings').upsert({
        id: workspaceId,
        workspace_id: workspaceId,
        profile: state.profile,
        billing: state.billing,
        updated_at: new Date().toISOString(),
      }),
    ]);
  } catch (err) {
    console.warn('Supabase workspace seed warning:', err);
  }
}

export async function fetchSupabaseState(
  workspaceId: string,
  fallbackSeed: RoarkDatabaseState,
): Promise<RoarkDatabaseState | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;

  const { data: settingsCheck, error: settingsCheckError } = await supabase
    .from('workspace_settings')
    .select('id')
    .eq('workspace_id', workspaceId)
    .maybeSingle();

  if (settingsCheckError) {
    return null;
  }

  if (!settingsCheck) {
    await seedSupabaseWorkspace(workspaceId, fallbackSeed);
  }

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
    supabase
      .from('leads')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false }),
    supabase.from('clients').select('*').eq('workspace_id', workspaceId),
    supabase
      .from('bookings')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('date', { ascending: true }),
    supabase
      .from('revenue_ledger')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('booked_date', { ascending: false }),
    supabase.from('unibox_threads').select('*').eq('workspace_id', workspaceId),
    supabase
      .from('activity_events')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(25),
    supabase
      .from('daily_metrics')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('date', { ascending: true }),
    supabase.from('team_members').select('*').eq('workspace_id', workspaceId),
    supabase.from('integrations').select('*').eq('workspace_id', workspaceId),
    supabase
      .from('workspace_settings')
      .select('*')
      .eq('workspace_id', workspaceId)
      .maybeSingle(),
  ]);

  if (
    leadsRes.error ||
    !leadsRes.data ||
    clientsRes.error ||
    bookingsRes.error ||
    ledgerRes.error ||
    threadsRes.error ||
    settingsRes.error
  ) {
    return null;
  }

  return {
    workspaceId,
    storageMode: 'supabase',
    isSeededSample: fallbackSeed.isSeededSample,
    leads: leadsRes.data.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      name: String(r.name),
      phone: String(r.phone),
      email: String(r.email),
      address: String(r.address),
      city: String(r.city),
      jobValue: Number(r.job_value ?? 0),
      roarkScore: Number(r.roark_score ?? 75),
      stage: r.stage as Lead['stage'],
      source: r.source as Lead['source'],
      roofSummary: String(r.roof_summary ?? ''),
      insuranceCarrier: String(r.insurance_carrier ?? ''),
      speedToLeadSeconds: Number(r.speed_to_lead_seconds ?? 12),
      assignedRep: String(r.assigned_rep ?? 'Operator'),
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
      stage: t.stage as UniboxThread['stage'],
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
    profile: (settingsRes.data?.profile as UserProfile) ?? fallbackSeed.profile,
    billing: (settingsRes.data?.billing as BillingState) ?? fallbackSeed.billing,
  };
}

export async function syncLeadToSupabase(workspaceId: string, lead: Lead): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    const text = `${lead.name} ${lead.city} ${lead.source} ${lead.insuranceCarrier} ${lead.roofSummary} ${lead.stage}`;
    const embedding = await generateEmbedding768(text);
    await supabase.from('leads').upsert({
      id: lead.id,
      workspace_id: workspaceId,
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
      embedding,
      created_at: lead.createdAt,
    });
    await supabase.from('lead_knowledge_chunks').insert({
      workspace_id: workspaceId,
      lead_id: lead.id,
      chunk_type: 'roof_summary',
      content: text,
      embedding,
      metadata: { stage: lead.stage, jobValue: lead.jobValue, city: lead.city },
    });
  } catch (err) {
    console.warn('Supabase syncLead warning:', err);
  }
}

export async function deleteLeadFromSupabase(workspaceId: string, leadId: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('leads').delete().eq('workspace_id', workspaceId).eq('id', leadId);
  } catch (err) {
    console.warn('Supabase deleteLead warning:', err);
  }
}

export async function syncClientToSupabase(
  workspaceId: string,
  client: ClientRecord,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('clients').upsert({
      id: client.id,
      workspace_id: workspaceId,
      name: client.name,
      property_address: client.propertyAddress,
      city: client.city,
      phone: client.phone,
      email: client.email,
      roof_type: client.roofType,
      roof_age_years: client.roofAgeYears,
      square_footage: client.squareFootage,
      lifetime_value: client.lifetimeValue,
      claim_status: client.claimStatus,
      carrier: client.carrier,
      last_service_date: client.lastServiceDate,
    });
  } catch (err) {
    console.warn('Supabase syncClient warning:', err);
  }
}

export async function deleteClientFromSupabase(
  workspaceId: string,
  clientId: string,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('clients').delete().eq('workspace_id', workspaceId).eq('id', clientId);
  } catch (err) {
    console.warn('Supabase deleteClient warning:', err);
  }
}

export async function syncBookingsToSupabase(
  workspaceId: string,
  bookings: BookingRecord[],
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase || bookings.length === 0) return;
  try {
    await supabase.from('bookings').upsert(
      bookings.map((b) => ({
        id: b.id,
        workspace_id: workspaceId,
        lead_id: b.leadId ?? null,
        homeowner_name: b.homeownerName,
        address: b.address,
        city: b.city,
        date: b.date,
        time_slot: b.timeSlot,
        inspector_name: b.inspectorName,
        inspection_type: b.inspectionType,
        estimated_value: b.estimatedValue,
        status: b.status,
        notes: b.notes,
      })),
    );
  } catch (err) {
    console.warn('Supabase syncBookings warning:', err);
  }
}

export async function deleteBookingFromSupabase(
  workspaceId: string,
  bookingId: string,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('bookings').delete().eq('workspace_id', workspaceId).eq('id', bookingId);
  } catch (err) {
    console.warn('Supabase deleteBooking warning:', err);
  }
}

export async function syncLedgerRowToSupabase(
  workspaceId: string,
  row: RevenueLedgerRow,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('revenue_ledger').upsert({
      id: row.id,
      workspace_id: workspaceId,
      lead_id: row.leadId ?? null,
      lead_name: row.leadName,
      city: row.city,
      original_status: row.originalStatus,
      ai_call_date: row.aiCallDate,
      booked_date: row.bookedDate,
      job_value: row.jobValue,
      roark_fee: row.roarkFee,
      status: row.status,
      lead_source: row.leadSource,
      roof_notes: row.roofNotes,
      is_featured_roi: Boolean(row.isFeaturedRoi),
    });
  } catch (err) {
    console.warn('Supabase syncLedgerRow warning:', err);
  }
}

export async function deleteLedgerRowFromSupabase(
  workspaceId: string,
  rowId: string,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('revenue_ledger').delete().eq('workspace_id', workspaceId).eq('id', rowId);
  } catch (err) {
    console.warn('Supabase deleteLedgerRow warning:', err);
  }
}

export async function syncThreadToSupabase(
  workspaceId: string,
  thread: UniboxThread,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('unibox_threads').upsert({
      id: thread.id,
      workspace_id: workspaceId,
      lead_name: thread.leadName,
      address: thread.address,
      city: thread.city,
      stage: thread.stage,
      roark_score: thread.roarkScore,
      job_value: thread.jobValue,
      channel: thread.channel,
      unread: thread.unread,
      ai_summary: thread.aiSummary,
      updated_at: thread.updatedAt,
      messages: thread.messages,
    });
  } catch (err) {
    console.warn('Supabase syncThread warning:', err);
  }
}

export async function syncActivityToSupabase(
  workspaceId: string,
  event: ActivityEvent,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('activity_events').upsert({
      id: event.id,
      workspace_id: workspaceId,
      message: event.message,
      city: event.city,
      category: event.category,
      timestamp_label: event.timestampLabel,
      created_at: event.createdAt,
      value_delta: event.valueDelta ?? null,
    });
  } catch (err) {
    console.warn('Supabase syncActivity warning:', err);
  }
}

export async function syncDailyMetricToSupabase(
  workspaceId: string,
  metric: DailyRevenuePoint,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('daily_metrics').upsert({
      workspace_id: workspaceId,
      date: metric.date,
      day: metric.day,
      current_month: metric.currentMonth,
      last_month: metric.lastMonth,
      leads_handled: metric.leadsHandled,
      inspections_booked: metric.inspectionsBooked,
    });
  } catch (err) {
    console.warn('Supabase syncDailyMetric warning:', err);
  }
}

export async function syncTeamMemberToSupabase(
  workspaceId: string,
  member: TeamMember,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('team_members').upsert({
      id: member.id,
      workspace_id: workspaceId,
      name: member.name,
      email: member.email,
      role: member.role,
      territory: member.territory,
      active_jobs: member.activeJobs,
      close_rate: member.closeRate,
      status: member.status,
    });
  } catch (err) {
    console.warn('Supabase syncTeamMember warning:', err);
  }
}

export async function deleteTeamMemberFromSupabase(
  workspaceId: string,
  memberId: string,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase
      .from('team_members')
      .delete()
      .eq('workspace_id', workspaceId)
      .eq('id', memberId);
  } catch (err) {
    console.warn('Supabase deleteTeamMember warning:', err);
  }
}

export async function syncIntegrationToSupabase(
  workspaceId: string,
  item: IntegrationItem,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('integrations').upsert({
      id: item.id,
      workspace_id: workspaceId,
      name: item.name,
      category: item.category,
      description: item.description,
      connected: item.connected,
      last_sync: item.lastSync,
      synced_records: item.syncedRecords,
      webhook_url: item.webhookUrl,
    });
  } catch (err) {
    console.warn('Supabase syncIntegration warning:', err);
  }
}

export async function syncWorkspaceSettingsToSupabase(
  workspaceId: string,
  profile: UserProfile,
  billing: BillingState,
): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;
  try {
    await supabase.from('workspaces').upsert({
      id: workspaceId,
      name: profile.companyName || 'Roark Workspace',
    });
    await supabase.from('workspace_settings').upsert({
      id: workspaceId,
      workspace_id: workspaceId,
      profile,
      billing,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Supabase syncWorkspaceSettings warning:', err);
  }
}

// Supabase Storage: roof-documents bucket + public.roof_documents metadata table
export async function uploadRoofDocumentToSupabase(input: {
  workspaceId: string;
  id: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  category: RoofDocumentCategory;
  uploadedBy: string;
  clientId?: string;
  bookingId?: string;
  leadId?: string;
}): Promise<RoofDocumentRecord | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;

  const folder = input.clientId
    ? `${input.workspaceId}/clients/${input.clientId}`
    : input.bookingId
      ? `${input.workspaceId}/bookings/${input.bookingId}`
      : `${input.workspaceId}/workspace`;
  const storagePath = `${folder}/${input.id}-${input.fileName}`;

  const { error: uploadErr } = await supabase.storage
    .from(ROOF_DOCUMENTS_BUCKET)
    .upload(storagePath, input.buffer, {
      contentType: input.mimeType,
      upsert: true,
    });

  if (uploadErr) {
    throw new Error(`Supabase Storage upload failed: ${uploadErr.message}`);
  }

  const record: RoofDocumentRecord = {
    id: input.id,
    clientId: input.clientId,
    bookingId: input.bookingId,
    leadId: input.leadId,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.byteLength,
    category: input.category,
    storageBucket: ROOF_DOCUMENTS_BUCKET,
    storagePath,
    uploadedBy: input.uploadedBy,
    createdAt: new Date().toISOString(),
  };

  const { error: metaErr } = await supabase.from('roof_documents').insert({
    id: record.id,
    workspace_id: input.workspaceId,
    client_id: record.clientId ?? null,
    booking_id: record.bookingId ?? null,
    lead_id: record.leadId ?? null,
    file_name: record.fileName,
    mime_type: record.mimeType,
    size_bytes: record.sizeBytes,
    category: record.category,
    storage_bucket: record.storageBucket,
    storage_path: record.storagePath,
    uploaded_by: record.uploadedBy,
    created_at: record.createdAt,
  });

  if (metaErr) {
    await supabase.storage.from(ROOF_DOCUMENTS_BUCKET).remove([storagePath]);
    throw new Error(`Failed to record document metadata: ${metaErr.message}`);
  }

  return record;
}

export async function listRoofDocumentsFromSupabase(
  workspaceId: string,
  filter?: {
    clientId?: string;
    bookingId?: string;
    leadId?: string;
  },
): Promise<RoofDocumentRecord[] | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;

  let query = supabase
    .from('roof_documents')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  if (filter?.clientId) query = query.eq('client_id', filter.clientId);
  if (filter?.bookingId) query = query.eq('booking_id', filter.bookingId);
  if (filter?.leadId) query = query.eq('lead_id', filter.leadId);

  const { data, error } = await query;
  if (error || !data) return null;

  return data.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    clientId: row.client_id ? String(row.client_id) : undefined,
    bookingId: row.booking_id ? String(row.booking_id) : undefined,
    leadId: row.lead_id ? String(row.lead_id) : undefined,
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    category: (row.category as RoofDocumentCategory) || 'Inspection Photo',
    storageBucket: String(row.storage_bucket || ROOF_DOCUMENTS_BUCKET),
    storagePath: String(row.storage_path),
    uploadedBy: String(row.uploaded_by || 'Operator'),
    createdAt: String(row.created_at),
  }));
}

export async function getRoofDocumentSignedUrlFromSupabase(
  storagePath: string,
): Promise<string | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;
  const { data, error } = await supabase.storage
    .from(ROOF_DOCUMENTS_BUCKET)
    .createSignedUrl(storagePath, 3600);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function deleteRoofDocumentFromSupabase(
  workspaceId: string,
  docId: string,
): Promise<boolean> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return false;
  const { data: row } = await supabase
    .from('roof_documents')
    .select('storage_path')
    .eq('workspace_id', workspaceId)
    .eq('id', docId)
    .maybeSingle();

  if (row?.storage_path) {
    await supabase.storage.from(ROOF_DOCUMENTS_BUCKET).remove([String(row.storage_path)]);
  }
  const { error } = await supabase
    .from('roof_documents')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('id', docId);
  return !error;
}

export async function semanticSearchLeads(
  workspaceId: string,
  query: string,
  localLeads: Lead[],
  limit = 8,
): Promise<{ engine: 'supabase-pgvector' | 'local-vector'; matches: SemanticLeadMatch[] }> {
  const queryEmbedding = await generateEmbedding768(query);
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('match_leads_semantic', {
        query_embedding: queryEmbedding,
        match_threshold: 0.12,
        match_count: limit,
        p_workspace_id: workspaceId,
      });
      if (!error && Array.isArray(data) && data.length > 0) {
        return {
          engine: 'supabase-pgvector',
          matches: data.map((row: Record<string, unknown>) => ({
            leadId: String(row['lead_id']),
            name: String(row['name']),
            city: String(row['city']),
            stage: String(row['stage']),
            jobValue: Number(row['job_value'] ?? 0),
            roofSummary: String(row['roof_summary'] ?? ''),
            similarity: Number(Number(row['similarity'] ?? 0).toFixed(4)),
          })),
        };
      }
    } catch (err) {
      console.warn('Supabase pgvector RPC fallback to local cosine search:', err);
    }
  }

  const hits = rankSemanticMatches(
    query,
    localLeads.map((lead) => ({
      item: lead,
      text: `${lead.name} ${lead.city} ${lead.source} ${lead.insuranceCarrier} ${lead.roofSummary} ${lead.stage}`,
    })),
    { limit, threshold: 0.05 },
  );

  return {
    engine: 'local-vector',
    matches: hits.map(({ item, similarity }) => ({
      leadId: item.id,
      name: item.name,
      city: item.city,
      stage: item.stage,
      jobValue: item.jobValue,
      roofSummary: item.roofSummary,
      similarity,
    })),
  };
}

export async function enqueueSupabaseJob(
  jobType: string,
  payload: Record<string, unknown>,
  delaySeconds = 0,
): Promise<string | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('enqueue_recovery_job', {
      p_job_type: jobType,
      p_payload: payload,
      p_delay_seconds: delaySeconds,
    });
    if (error) return null;
    return typeof data === 'string' ? data : String(data ?? '');
  } catch {
    return null;
  }
}

export async function listSupabaseQueueJobs(): Promise<BackendJobRecord[] | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('backend_jobs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error || !data) return null;
    return data.map((row: Record<string, unknown>) => ({
      id: String(row.id),
      jobType: String(row.job_type),
      payload: (row.payload as Record<string, unknown>) ?? {},
      status: row.status as BackendJobRecord['status'],
      attempts: Number(row.attempts ?? 0),
      scheduledFor: String(row.scheduled_for),
      completedAt: row.completed_at ? String(row.completed_at) : undefined,
      lastError: row.last_error ? String(row.last_error) : undefined,
      createdAt: String(row.created_at),
    }));
  } catch {
    return null;
  }
}

export async function invokeSupabaseEdgeFunction(
  functionName: EdgeFunctionName,
  body: Record<string, unknown>,
): Promise<{ invokedRemote: boolean; data?: unknown }> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return { invokedRemote: false };
  }
  try {
    const headers: Record<string, string> = {};
    const edgeSecret = process.env['ROARK_EDGE_SECRET']?.trim();
    if (edgeSecret) {
      headers['x-roark-edge-secret'] = edgeSecret;
    }
    const { data, error } = await supabase.functions.invoke(functionName, {
      body,
      headers,
    });
    if (error) {
      return { invokedRemote: false };
    }
    return { invokedRemote: true, data };
  } catch {
    return { invokedRemote: false };
  }
}
