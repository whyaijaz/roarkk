import type {
  BillingState,
  BookingRecord,
  ClientRecord,
  Lead,
  MessageChannel,
  PipelineStage,
  RoarkDatabaseState,
  TeamMember,
  UserProfile,
} from '../types/roark';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const roarkApi = {
  getBootstrap: () => requestJson<RoarkDatabaseState>('/api/bootstrap'),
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
  createClient: (payload: Omit<ClientRecord, 'id'>) =>
    requestJson<RoarkDatabaseState>('/api/clients', {
      method: 'POST',
      body: JSON.stringify(payload),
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
  bulkUpdateBookings: (
    ids: string[],
    updates: Partial<Pick<BookingRecord, 'status' | 'inspectorName'>>,
  ) =>
    requestJson<RoarkDatabaseState>('/api/bookings/bulk', {
      method: 'PATCH',
      body: JSON.stringify({ ids, ...updates }),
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
  triggerAiFollowup: () =>
    requestJson<RoarkDatabaseState>('/api/ai/trigger-followup', {
      method: 'POST',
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
