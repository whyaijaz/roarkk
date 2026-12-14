import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

export interface RealtimeConfigResponse {
  realtimeEnabled: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
}

const WORKSPACE_TABLES = [
  'leads',
  'clients',
  'bookings',
  'revenue_ledger',
  'unibox_threads',
  'activity_events',
  'daily_metrics',
  'team_members',
  'integrations',
  'workspace_settings',
  'roof_documents',
];

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

function getBrowserSupabaseClient(url: string, anonKey: string): SupabaseClient {
  const key = `${url}::${anonKey}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedKey = key;
  }
  return cachedClient;
}

export function subscribeWorkspaceRealtime(options: {
  getAuthToken: () => string | null;
  onSyncNeeded: (source: 'supabase-realtime' | 'sse-events') => void;
}): () => void {
  let disposed = false;
  let channel: RealtimeChannel | null = null;
  let sse: EventSource | null = null;
  let debounceTimer: number | null = null;

  const scheduleSync = (source: 'supabase-realtime' | 'sse-events') => {
    if (disposed) return;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      if (!disposed) {
        options.onSyncNeeded(source);
      }
    }, 220);
  };

  async function init() {
    try {
      const cfgRes = await fetch('/api/config/realtime');
      if (!cfgRes.ok || disposed) return;
      const cfg = (await cfgRes.json()) as RealtimeConfigResponse;
      if (disposed) return;

      if (cfg.realtimeEnabled && cfg.supabaseUrl && cfg.supabaseAnonKey) {
        const client = getBrowserSupabaseClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        const sub = client.channel(`roark-workspace-${Date.now()}`);
        for (const table of WORKSPACE_TABLES) {
          sub.on(
            'postgres_changes',
            { event: '*', schema: 'public', table },
            () => scheduleSync('supabase-realtime'),
          );
        }
        sub.subscribe();
        channel = sub;
      }

      const token = options.getAuthToken();
      if (!token || disposed) return;
      const ticketRes = await fetch('/api/realtime/ticket', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (!ticketRes.ok || disposed) return;
      const { ticket } = (await ticketRes.json()) as { ticket?: string };
      if (!ticket || disposed) return;

      const source = new EventSource(`/api/realtime/events?ticket=${encodeURIComponent(ticket)}`);
      source.addEventListener('workspace_changed', () => {
        scheduleSync('sse-events');
      });
      sse = source;
    } catch {
      // Realtime degrades silently without interrupting user operations
    }
  }

  void init();

  return () => {
    disposed = true;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    if (channel && cachedClient) {
      void cachedClient.removeChannel(channel);
    }
    if (sse) {
      sse.close();
    }
  };
}
