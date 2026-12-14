import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 10 * 60 * 1000; // Short-lived exchange window -> upgraded to in-memory Bearer token
const MAX_SESSIONS = 5000;

export type GoogleOAuthFlowMode = 'google-direct' | 'supabase-google';

interface PendingStateEntry {
  nonceHash: string;
  flowMode: GoogleOAuthFlowMode;
  expiresAt: number;
}

interface PendingPkceEntry {
  storageEntries: Record<string, string>;
  expiresAt: number;
}

interface OAuthExchangeEntry {
  userId: string;
  email: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __roarkOAuthStates?: Map<string, PendingStateEntry>;
  __roarkSupabasePkce?: Map<string, PendingPkceEntry>;
  __roarkOAuthSessions?: Map<string, OAuthExchangeEntry>;
};

const pendingStates = (globalStore.__roarkOAuthStates ??= new Map());
const pendingSupabasePkce = (globalStore.__roarkSupabasePkce ??= new Map());
const oauthSessions = (globalStore.__roarkOAuthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'roark_oauth_state_nonce';
export const OAUTH_SESSION_COOKIE_NAME = 'roark_oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  hostHeader?: string,
): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  if (originHeader === 'http://localhost:3000' || originHeader === 'http://127.0.0.1:3000') {
    return true;
  }
  if (hostHeader) {
    try {
      const originHost = new URL(originHeader).host;
      if (originHost === hostHeader) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(flowMode: GoogleOAuthFlowMode = 'google-direct'): {
  state: string;
  nonce: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    flowMode,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; flowMode?: GoogleOAuthFlowMode } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const valid =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return valid ? { valid: true, flowMode: entry.flowMode } : { valid: false };
}

export function saveSupabasePkceSession(
  nonce: string,
  storageEntries: Record<string, string>,
): void {
  const now = Date.now();
  for (const [key, entry] of pendingSupabasePkce.entries()) {
    if (entry.expiresAt <= now) pendingSupabasePkce.delete(key);
  }
  while (pendingSupabasePkce.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingSupabasePkce.keys().next().value;
    if (!oldestKey) break;
    pendingSupabasePkce.delete(oldestKey);
  }
  pendingSupabasePkce.set(sha256Hex(nonce), {
    storageEntries,
    expiresAt: now + STATE_TTL_MS,
  });
}

export function consumeSupabasePkceSession(
  cookieNonce: string | undefined,
): Record<string, string> | null {
  if (!cookieNonce) return null;
  const key = sha256Hex(cookieNonce);
  const entry = pendingSupabasePkce.get(key);
  if (!entry) return null;
  pendingSupabasePkce.delete(key);
  if (entry.expiresAt <= Date.now()) return null;
  return entry.storageEntries;
}

export function saveOAuthExchangeSession(
  sessionId: string,
  userId: string,
  email: string,
): void {
  const now = Date.now();
  for (const [key, entry] of oauthSessions.entries()) {
    if (entry.expiresAt <= now) oauthSessions.delete(key);
  }
  while (oauthSessions.size >= MAX_SESSIONS) {
    const oldestKey = oauthSessions.keys().next().value;
    if (!oldestKey) break;
    oauthSessions.delete(oldestKey);
  }
  oauthSessions.set(sessionId, {
    userId,
    email,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function consumeOAuthExchangeSession(
  sessionId: string | undefined,
): OAuthExchangeEntry | null {
  if (!sessionId) return null;
  const entry = oauthSessions.get(sessionId);
  if (!entry) return null;
  oauthSessions.delete(sessionId);
  if (entry.expiresAt <= Date.now()) return null;
  return entry;
}

export function peekOAuthExchangeSession(
  sessionId: string | undefined,
): OAuthExchangeEntry | null {
  if (!sessionId) return null;
  const entry = oauthSessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    oauthSessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteOAuthExchangeSession(sessionId: string | undefined): void {
  if (sessionId) oauthSessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Google authentication failed.' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Google authentication successful. Returning to Roark...'
    : 'Google authentication could not be completed. You can close this window.';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Roark · Google Sign-In</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; background: #111318; color: #F8FAFC; }
      .box { max-width: 360px; padding: 24px 28px; border-radius: 16px; border: 1px solid rgba(255,255,255,0.12); background: #171920; text-align: center; font-size: 14px; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="box">
      <p>${statusText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
            window.close();
          } else {
            window.location.href = '/';
          }
        } catch (_e) {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
