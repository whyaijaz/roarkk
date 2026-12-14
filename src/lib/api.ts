import type {
  BillingState,
  BookingRecord,
  ClientRecord,
  Lead,
  LeadSource,
  LedgerStatus,
  MessageChannel,
  PipelineStage,
  RoarkDatabaseState,
  RoofDocumentCategory,
  RoofDocumentRecord,
  TeamMember,
  UserProfile,
} from '../types/roark';
import type { AuthStatusResponse, AuthUser } from '../utils/auth';

let inMemoryAuthToken: string | null = null;
let unauthorizedListener: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedListener = handler;
}

export interface AuthSessionPayload {
  token: string;
  user: AuthUser;
  state: RoarkDatabaseState;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };

  if (inMemoryAuthToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${inMemoryAuthToken}`;
  }

  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers,
  });
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/')) {
      inMemoryAuthToken = null;
      unauthorizedListener?.();
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const roarkApi = {
  getAuthStatus: () => requestJson<AuthStatusResponse>('/api/auth/status'),
  restoreCookieSession: () =>
    requestJson<AuthSessionPayload>('/api/auth/session', {
      method: 'POST',
    }),
  getGoogleAuthUrl: async (): Promise<{ url: string; redirectUri?: string }> => {
    const res = await fetch('/api/auth/google/url', { credentials: 'include' });
    const body = (await res.json().catch(() => ({}))) as {
      url?: string;
      error?: string;
      redirectUri?: string;
    };
    if (!res.ok || !body.url) {
      const err = new Error(body.error || 'Google Sign-In is unavailable.') as Error & {
        redirectUri?: string;
      };
      err.redirectUri = body.redirectUri;
      throw err;
    }
    return { url: body.url, redirectUri: body.redirectUri };
  },
  completeGoogleSession: () =>
    requestJson<AuthSessionPayload>('/api/auth/google/session', {
      method: 'POST',
    }),
  login: (payload: { email: string; password: string }) =>
    requestJson<AuthSessionPayload>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  signup: (payload: {
    name: string;
    companyName: string;
    email: string;
    password: string;
    roleTitle?: string;
  }) =>
    requestJson<AuthSessionPayload>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  forgotPassword: (email: string) =>
    requestJson<{ ok: boolean; delivery: 'email' | 'unavailable'; message: string }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
    ),
  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    requestJson<RoarkDatabaseState>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  semanticSearchLeads: (query: string, limit = 8) =>
    requestJson<{
      engine: 'supabase-pgvector' | 'local-vector';
      matches: Array<{
        leadId: string;
        name: string;
        city: string;
        stage: string;
        jobValue: number;
        roofSummary: string;
        similarity: number;
      }>;
    }>('/api/vector/search', {
      method: 'POST',
      body: JSON.stringify({ query, limit }),
    }),
  getBootstrap: () => requestJson<RoarkDatabaseState>('/api/bootstrap'),
  seedDemoWorkspace: () =>
    requestJson<RoarkDatabaseState>('/api/workspace/seed-demo', {
      method: 'POST',
    }),
  createLead: (payload: Omit<Lead, 'id' | 'createdAt' | 'lastTouch' | 'speedToLeadSeconds' | 'avatarColor'>) =>
    requestJson<{ lead: Lead; state: RoarkDatabaseState }>('/api/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateLeadStage: (leadId: string, stage: PipelineStage) =>
    requestJson<RoarkDatabaseState>(`/api/leads/${leadId}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage }),
    }),
  updateLead: (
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
  ) =>
    requestJson<RoarkDatabaseState>(`/api/leads/${leadId}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteLead: (leadId: string) =>
    requestJson<RoarkDatabaseState>(`/api/leads/${leadId}`, {
      method: 'DELETE',
    }),
  convertLeadToBooking: (
    leadId: string,
    payload: {
      date: string;
      timeSlot: string;
      inspectorName: string;
      inspectionType: BookingRecord['inspectionType'];
      notes?: string;
    },
  ) =>
    requestJson<RoarkDatabaseState>(`/api/leads/${leadId}/convert-booking`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createClient: (payload: Omit<ClientRecord, 'id'>) =>
    requestJson<RoarkDatabaseState>('/api/clients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateClient: (clientId: string, updates: Partial<Omit<ClientRecord, 'id'>>) =>
    requestJson<RoarkDatabaseState>(`/api/clients/${clientId}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteClient: (clientId: string) =>
    requestJson<RoarkDatabaseState>(`/api/clients/${clientId}`, {
      method: 'DELETE',
    }),
  createBooking: (payload: Omit<BookingRecord, 'id' | 'status'>) =>
    requestJson<RoarkDatabaseState>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBookingStatus: (bookingId: string, status: BookingRecord['status']) =>
    requestJson<RoarkDatabaseState>(`/api/bookings/${bookingId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  updateBooking: (
    bookingId: string,
    updates: Partial<Pick<BookingRecord, 'status' | 'date' | 'timeSlot' | 'inspectorName' | 'notes'>>,
  ) =>
    requestJson<RoarkDatabaseState>(`/api/bookings/${bookingId}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteBooking: (bookingId: string) =>
    requestJson<RoarkDatabaseState>(`/api/bookings/${bookingId}`, {
      method: 'DELETE',
    }),
  bulkUpdateBookings: (
    ids: string[],
    updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>,
  ) =>
    requestJson<RoarkDatabaseState>('/api/bookings/bulk', {
      method: 'PATCH',
      body: JSON.stringify({ ids, ...updates }),
    }),
  createThread: (payload: {
    leadName: string;
    address: string;
    city: string;
    channel: MessageChannel;
    jobValue?: number;
    initialMessage: string;
  }) =>
    requestJson<RoarkDatabaseState>('/api/threads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendMessage: (threadId: string, body: string, channel: MessageChannel) =>
    requestJson<RoarkDatabaseState>(`/api/threads/${threadId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body, channel }),
    }),
  markThreadRead: (threadId: string) =>
    requestJson<RoarkDatabaseState>(`/api/threads/${threadId}/read`, {
      method: 'POST',
    }),
  createLedgerRow: (payload: {
    leadName: string;
    city: string;
    originalStatus?: string;
    aiCallDate?: string;
    bookedDate: string;
    jobValue: number;
    roarkFee?: number;
    status: LedgerStatus;
    leadSource: LeadSource;
    roofNotes?: string;
  }) =>
    requestJson<RoarkDatabaseState>('/api/ledger', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateLedgerRow: (
    rowId: string,
    updates: {
      leadName?: string;
      city?: string;
      status?: LedgerStatus;
      jobValue?: number;
      roarkFee?: number;
      roofNotes?: string;
    },
  ) =>
    requestJson<RoarkDatabaseState>(`/api/ledger/${rowId}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteLedgerRow: (rowId: string) =>
    requestJson<RoarkDatabaseState>(`/api/ledger/${rowId}`, {
      method: 'DELETE',
    }),
  triggerAiFollowup: () =>
    requestJson<RoarkDatabaseState>('/api/ai/trigger-followup', {
      method: 'POST',
    }),
  draftAiReply: (threadId: string, channel: 'SMS' | 'Email') =>
    requestJson<{
      draft: string;
      rationale: string;
      suggestedSlot: string;
      engine: string;
    }>('/api/ai/reply-draft', {
      method: 'POST',
      body: JSON.stringify({ threadId, channel }),
    }),
  listDocuments: (filter?: { clientId?: string; bookingId?: string; leadId?: string }) => {
    const params = new URLSearchParams();
    if (filter?.clientId) params.set('clientId', filter.clientId);
    if (filter?.bookingId) params.set('bookingId', filter.bookingId);
    if (filter?.leadId) params.set('leadId', filter.leadId);
    const qs = params.toString();
    return requestJson<{ documents: RoofDocumentRecord[] }>(
      `/api/storage/documents${qs ? `?${qs}` : ''}`,
    );
  },
  uploadDocument: (payload: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    category: RoofDocumentCategory;
    clientId?: string;
    bookingId?: string;
    leadId?: string;
  }) =>
    requestJson<{ document: RoofDocumentRecord }>('/api/storage/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  downloadDocument: async (docId: string, fileName: string): Promise<void> => {
    const { signedUrl } = await requestJson<{ signedUrl: string }>(
      `/api/storage/documents/${encodeURIComponent(docId)}/download?mode=url`,
    );
    const isRemoteSigned = /^https?:\/\//i.test(signedUrl);
    const res = await fetch(signedUrl, {
      credentials: isRemoteSigned ? 'omit' : 'include',
      headers:
        !isRemoteSigned && inMemoryAuthToken
          ? { Authorization: `Bearer ${inMemoryAuthToken}` }
          : undefined,
    });
    if (!res.ok) {
      throw new Error(`Unable to download document (${res.status})`);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  },
  deleteDocument: (docId: string) =>
    requestJson<{ ok: boolean }>(`/api/storage/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    }),
  updateProfile: (payload: Partial<UserProfile>) =>
    requestJson<RoarkDatabaseState>('/api/settings/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  toggleIntegration: (integrationId: string, connected: boolean) =>
    requestJson<RoarkDatabaseState>(`/api/settings/integrations/${integrationId}`, {
      method: 'PATCH',
      body: JSON.stringify({ connected }),
    }),
  syncIntegration: (integrationId: string) =>
    requestJson<RoarkDatabaseState>(`/api/settings/integrations/${integrationId}/sync`, {
      method: 'POST',
    }),
  upsertTeamMember: (member: Omit<TeamMember, 'id'> & { id?: string }) =>
    requestJson<RoarkDatabaseState>('/api/settings/team', {
      method: 'POST',
      body: JSON.stringify(member),
    }),
  removeTeamMember: (memberId: string) =>
    requestJson<RoarkDatabaseState>(`/api/settings/team/${memberId}`, {
      method: 'DELETE',
    }),
  updateBilling: (payload: Partial<BillingState>) =>
    requestJson<RoarkDatabaseState>('/api/settings/billing', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
