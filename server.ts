import 'dotenv/config';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  AUTH_SESSION_COOKIE_NAME,
  issueBearerToken,
  revokeSessionToken,
  verifyBearerToken,
  verifyRawToken,
} from './src/server/auth.ts';
import {
  OAUTH_SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthExchangeSession,
  consumeOAuthState,
  consumeSupabasePkceSession,
  createOAuthState,
  deleteOAuthExchangeSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  peekOAuthExchangeSession,
  renderOAuthCallbackHtml,
  saveOAuthExchangeSession,
  saveSupabasePkceSession,
} from './src/server/oauthHelpers.ts';
import {
  appendThreadMessage,
  authenticateAuthUser,
  bulkUpdateBookings,
  changeAuthPassword,
  convertLeadToBooking,
  createBooking,
  createClientRecord,
  createLead,
  createUniboxThread,
  deleteBooking,
  deleteClientRecord,
  deleteLead,
  deleteLedgerRow,
  deleteWorkspaceDocument,
  draftThreadAiReply,
  enqueueWorkspaceJob,
  findAuthUserById,
  getBootstrapState,
  getQueueSnapshot,
  getWorkspaceDocumentDownload,
  hasRegisteredAccounts,
  listWorkspaceDocuments,
  markThreadRead,
  processWorkspaceQueue,
  registerAuthUser,
  removeTeamMember,
  requestPasswordReset,
  searchWorkspaceLeadsSemantic,
  seedDemoWorkspace,
  subscribeRealtimeChanges,
  syncIntegrationNow,
  toggleIntegration,
  triggerAiFollowup,
  triggerWorkspaceCron,
  updateBillingSettings,
  updateBooking,
  updateClientRecord,
  updateLeadDetails,
  updateProfileSettings,
  uploadWorkspaceDocument,
  upsertGoogleAuthUser,
  upsertLedgerRow,
  upsertTeamMember,
} from './src/server/store.ts';
import {
  exchangeSupabaseGoogleCodeWithPkce,
  getPublicRealtimeConfig,
  getSupabaseGoogleOAuthUrlWithPkce,
  invokeSupabaseEdgeFunction,
  isGoogleAuthAvailable,
  isGoogleDirectOAuthConfigured,
  isSupabaseConfigured,
  syncLeadToSupabase,
} from './src/server/supabaseBackbone.ts';
import {
  PIPELINE_STAGES,
  type LeadSource,
  type LedgerStatus,
  type PipelineStage,
  type RoofDocumentCategory,
} from './src/types/roark.ts';
import type { AuthUser } from './src/utils/auth.ts';

const PORT = 3000;
const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 12;

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function isSecureRequest(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto.includes('https');
}

function getAuthCookieOptions(req: express.Request): express.CookieOptions {
  const secure = isSecureRequest(req);
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  };
}

function setAuthSessionCookie(req: express.Request, res: express.Response, token: string): void {
  res.cookie(AUTH_SESSION_COOKIE_NAME, token, getAuthCookieOptions(req));
}

function clearAuthSessionCookie(req: express.Request, res: express.Response): void {
  const opts = getAuthCookieOptions(req);
  delete opts.maxAge;
  res.clearCookie(AUTH_SESSION_COOKIE_NAME, opts);
}

function resolveSessionPayload(req: express.Request) {
  const bearerPayload = verifyBearerToken(req.headers.authorization);
  if (bearerPayload) {
    return { payload: bearerPayload, viaCookie: false };
  }
  const cookieToken = req.cookies?.[AUTH_SESSION_COOKIE_NAME] as string | undefined;
  const cookiePayload = verifyRawToken(cookieToken);
  if (cookiePayload) {
    return { payload: cookiePayload, viaCookie: true };
  }
  return { payload: null, viaCookie: false };
}

const sseTickets = new Map<string, { userId: string; workspaceId: string; expiresAt: number }>();

function issueSseTicket(userId: string, workspaceId: string): string {
  const now = Date.now();
  for (const [k, v] of sseTickets.entries()) {
    if (v.expiresAt <= now) sseTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, { userId, workspaceId, expiresAt: now + 30_000 });
  return ticket;
}

function consumeSseTicket(ticket: string | undefined): { userId: string; workspaceId: string } | null {
  if (!ticket) return null;
  const entry = sseTickets.get(ticket);
  if (!entry) return null;
  sseTickets.delete(ticket);
  if (entry.expiresAt <= Date.now()) return null;
  return { userId: entry.userId, workspaceId: entry.workspaceId };
}

interface AuthenticatedRequest extends express.Request {
  authUser?: AuthUser;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction,
) {
  try {
    const { payload, viaCookie } = resolveSessionPayload(req);
    if (!payload) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (
      viaCookie &&
      ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method.toUpperCase()) &&
      req.headers.origin &&
      !isAllowedRequestOrigin(req.headers.origin, req.headers.host)
    ) {
      res.status(403).json({ error: 'Forbidden request origin.' });
      return;
    }

    const user = await findAuthUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    req.authUser = {
      ...user,
      workspaceId: user.workspaceId || payload.workspaceId || 'ws-default',
    };
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Authentication required.' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));
  app.use(cookieParser());

  // Public Realtime Configuration (non-secret Supabase URL + Anon Key only)
  app.get('/api/config/realtime', (_req, res) => {
    res.json(getPublicRealtimeConfig());
  });

  app.get('/api/auth/status', async (req, res) => {
    try {
      const hasAccounts = await hasRegisteredAccounts();
      const { payload } = resolveSessionPayload(req);
      let user = payload ? await findAuthUserById(payload.sub) : null;

      if (!user) {
        const oauthSid = req.cookies?.[OAUTH_SESSION_COOKIE_NAME] as string | undefined;
        const oauthSession = peekOAuthExchangeSession(oauthSid);
        if (oauthSession) {
          user = await findAuthUserById(oauthSession.userId);
        }
      }

      res.json({
        authenticated: Boolean(user),
        hasAccounts,
        googleConfigured: isGoogleAuthAvailable(),
        supabaseConfigured: isSupabaseConfigured(),
        user,
      });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Failed to inspect auth status' });
    }
  });

  app.post('/api/auth/session', async (req, res) => {
    try {
      if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const { payload } = resolveSessionPayload(req);
      if (!payload) {
        res.status(401).json({ error: 'No active session found.' });
        return;
      }
      const user = await findAuthUserById(payload.sub);
      if (!user) {
        clearAuthSessionCookie(req, res);
        res.status(401).json({ error: 'Operator account no longer exists.' });
        return;
      }
      const workspaceId = user.workspaceId || payload.workspaceId || 'ws-default';
      const token = issueBearerToken({ ...user, workspaceId });
      setAuthSessionCookie(req, res, token);
      const state = await getBootstrapState(workspaceId);
      res.json({ token, user: { ...user, workspaceId }, state });
    } catch (error) {
      console.error('Session refresh error:', error);
      res.status(500).json({ error: 'Unable to restore session' });
    }
  });

  app.get('/api/auth/google/url', async (_req, res) => {
    try {
      const redirectUri = getRedirectUri('/auth/callback');

      // Prefer Supabase Auth Google OAuth PKCE when Supabase is configured
      if (isSupabaseConfigured()) {
        const { nonce } = createOAuthState('supabase-google');
        const pkceInit = await getSupabaseGoogleOAuthUrlWithPkce(redirectUri);
        if (pkceInit) {
          saveSupabasePkceSession(nonce, pkceInit.storageEntries);
          res.cookie(STATE_COOKIE_NAME, nonce, {
            ...STATE_COOKIE_OPTIONS,
            maxAge: 10 * 60 * 1000,
          });
          res.json({ url: pkceInit.url, provider: 'supabase' });
          return;
        }
      }

      if (isGoogleDirectOAuthConfigured()) {
        const { state, nonce } = createOAuthState('google-direct');
        res.cookie(STATE_COOKIE_NAME, nonce, {
          ...STATE_COOKIE_OPTIONS,
          maxAge: 10 * 60 * 1000,
        });

        const params = new URLSearchParams({
          client_id: process.env['GOOGLE_CLIENT_ID']!.trim(),
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: 'openid email profile',
          access_type: 'online',
          prompt: 'select_account',
          state,
        });
        res.json({ url: `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`, provider: 'google-direct' });
        return;
      }

      res.status(503).json({
        error:
          'Google Sign-In is ready once SUPABASE_URL & SUPABASE_ANON_KEY (with Google provider enabled) or GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET are added in Settings > Secrets.',
        redirectUri,
      });
    } catch (error) {
      console.error('Google OAuth URL error:', error);
      res.status(500).json({ error: 'Unable to prepare Google Sign-In.' });
    }
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const oauthError = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    if (oauthError || !code) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, oauthError || 'Missing Google authorization code.'));
      return;
    }

    try {
      const pkceStorage = consumeSupabasePkceSession(stateNonce);
      if (isSupabaseConfigured() && pkceStorage) {
        const supaProfile = await exchangeSupabaseGoogleCodeWithPkce(code, pkceStorage);
        if (supaProfile) {
          const authResult = await upsertGoogleAuthUser(supaProfile);
          const sessionId = crypto.randomBytes(32).toString('hex');
          saveOAuthExchangeSession(sessionId, authResult.user.id, authResult.user.email);
          res.cookie(OAUTH_SESSION_COOKIE_NAME, sessionId, {
            ...BASE_COOKIE_OPTIONS,
            maxAge: 10 * 60 * 1000,
          });
          res.type('html').send(renderOAuthCallbackHtml(true));
          return;
        }
      }

      const stateCheck = consumeOAuthState(state, stateNonce);
      if (stateCheck.valid && stateCheck.flowMode === 'google-direct') {
        const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: process.env['GOOGLE_CLIENT_ID'] || '',
            client_secret: process.env['GOOGLE_CLIENT_SECRET'] || '',
            code,
            redirect_uri: getRedirectUri('/auth/callback'),
          }),
        });

        const tokenData = (await tokenResp.json()) as {
          access_token?: string;
          error?: string;
          error_description?: string;
        };

        if (!tokenResp.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || tokenData.error || 'Google token exchange failed.');
        }

        const profileResp = await fetch(GOOGLE_USERINFO_URL, {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const profile = (await profileResp.json()) as {
          email?: string;
          name?: string;
          sub?: string;
        };
        if (!profileResp.ok || !profile.email) {
          throw new Error('Could not read Google account profile.');
        }

        const authResult = await upsertGoogleAuthUser({
          email: profile.email,
          name: profile.name || profile.email.split('@')[0],
          googleSub: profile.sub,
        });

        const sessionId = crypto.randomBytes(32).toString('hex');
        saveOAuthExchangeSession(sessionId, authResult.user.id, authResult.user.email);
        res.cookie(OAUTH_SESSION_COOKIE_NAME, sessionId, {
          ...BASE_COOKIE_OPTIONS,
          maxAge: 10 * 60 * 1000,
        });
        res.type('html').send(renderOAuthCallbackHtml(true));
        return;
      }

      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Invalid or expired OAuth state.'));
    } catch (err) {
      console.error('Google OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            err instanceof Error ? err.message : 'Google token exchange failed.',
          ),
        );
    }
  });

  app.post('/api/auth/google/session', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const oauthSid = req.cookies?.[OAUTH_SESSION_COOKIE_NAME] as string | undefined;
    const entry = consumeOAuthExchangeSession(oauthSid);
    res.clearCookie(OAUTH_SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);

    if (!entry) {
      res.status(401).json({ error: 'No active Google sign-in session found.' });
      return;
    }

    const user = await findAuthUserById(entry.userId);
    if (!user) {
      res.status(401).json({ error: 'Operator account no longer exists.' });
      return;
    }

    const token = issueBearerToken(user);
    setAuthSessionCookie(req, res, token);
    const state = await getBootstrapState(user.workspaceId);
    res.json({ token, user, state });
  });

  app.post('/api/auth/signup', async (req, res) => {
    try {
      const { name, companyName, email, password, roleTitle } = req.body ?? {};
      const result = await registerAuthUser({
        name: String(name ?? ''),
        companyName: String(companyName ?? ''),
        email: String(email ?? ''),
        password: String(password ?? ''),
        roleTitle: typeof roleTitle === 'string' ? roleTitle : undefined,
      });
      const token = issueBearerToken(result.user);
      setAuthSessionCookie(req, res, token);
      res.status(201).json({
        token,
        user: result.user,
        state: result.state,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to create account';
      if (msg.startsWith('CONFLICT:')) {
        res.status(409).json({ error: msg.slice('CONFLICT:'.length) });
        return;
      }
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      console.error('Signup error:', error);
      res.status(500).json({ error: 'Failed to create account' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (!email || !password) {
        res.status(400).json({ error: 'Work email and password are required.' });
        return;
      }
      const result = await authenticateAuthUser({
        email: String(email),
        password: String(password),
      });
      if (!result) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const token = issueBearerToken(result.user);
      setAuthSessionCookie(req, res, token);
      res.json({
        token,
        user: result.user,
        state: result.state,
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Failed to sign in' });
    }
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const email = String(req.body?.email ?? '').trim();
      const redirectTo = getRedirectUri('/login?mode=reset');
      const result = await requestPasswordReset(email, redirectTo);
      res.json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to process recovery request';
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      res.status(500).json({ error: 'Unable to send recovery email.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const { payload } = resolveSessionPayload(req);
    if (payload) {
      revokeSessionToken(payload);
    }
    clearAuthSessionCookie(req, res);
    const oauthSid = req.cookies?.[OAUTH_SESSION_COOKIE_NAME] as string | undefined;
    if (oauthSid) {
      deleteOAuthExchangeSession(oauthSid);
      res.clearCookie(OAUTH_SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body ?? {};
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const state = await changeAuthPassword(
        req.authUser.workspaceId,
        req.authUser.id,
        String(currentPassword ?? ''),
        String(newPassword ?? ''),
      );
      res.json(state);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to update password';
      if (msg.startsWith('INVALID_CURRENT:') || msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.split(':').slice(1).join(':') });
        return;
      }
      console.error('Change password error:', error);
      res.status(500).json({ error: 'Failed to update password' });
    }
  });

  // Realtime SSE stream (single-use ticket avoids placing Bearer token in URL)
  app.post('/api/realtime/ticket', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.json({ ticket: issueSseTicket(req.authUser.id, req.authUser.workspaceId) });
  });

  app.get('/api/realtime/events', (req, res) => {
    const ticket = typeof req.query['ticket'] === 'string' ? req.query['ticket'] : undefined;
    const valid = consumeSseTicket(ticket);
    if (!valid) {
      res.status(401).json({ error: 'Invalid or expired realtime ticket.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const unsubscribe = subscribeRealtimeChanges((event) => {
      if (event.workspaceId !== valid.workspaceId) return;
      res.write(`event: workspace_changed\ndata: ${JSON.stringify(event)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.use('/api/bootstrap', requireAuth);
  app.use('/api/workspace', requireAuth);
  app.use('/api/leads', requireAuth);
  app.use('/api/clients', requireAuth);
  app.use('/api/bookings', requireAuth);
  app.use('/api/threads', requireAuth);
  app.use('/api/ledger', requireAuth);
  app.use('/api/ai', requireAuth);
  app.use('/api/settings', requireAuth);
  app.use('/api/vector', requireAuth);
  app.use('/api/queue', requireAuth);
  app.use('/api/cron', requireAuth);
  app.use('/api/edge', requireAuth);
  app.use('/api/storage', requireAuth);

  app.get('/api/bootstrap', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await getBootstrapState(req.authUser!.workspaceId);
      res.json(state);
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Failed to load workspace data' });
    }
  });

  app.post('/api/workspace/seed-demo', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await seedDemoWorkspace(req.authUser!.workspaceId);
      res.json(state);
    } catch (error) {
      console.error('Seed demo workspace error:', error);
      res.status(500).json({ error: 'Failed to load sample storm workspace data' });
    }
  });

  // Supabase Storage Routes
  app.get('/api/storage/documents', async (req: AuthenticatedRequest, res) => {
    try {
      const docs = await listWorkspaceDocuments(req.authUser!.workspaceId, {
        clientId: typeof req.query['clientId'] === 'string' ? req.query['clientId'] : undefined,
        bookingId: typeof req.query['bookingId'] === 'string' ? req.query['bookingId'] : undefined,
        leadId: typeof req.query['leadId'] === 'string' ? req.query['leadId'] : undefined,
      });
      res.json({ documents: docs });
    } catch (error) {
      console.error('List documents error:', error);
      res.status(500).json({ error: 'Failed to list documents' });
    }
  });

  app.post('/api/storage/upload', async (req: AuthenticatedRequest, res) => {
    try {
      const { fileName, mimeType, base64Data, category, clientId, bookingId, leadId } = req.body ?? {};
      if (!fileName || !mimeType || !base64Data) {
        res.status(400).json({ error: 'File name, MIME type, and file contents are required.' });
        return;
      }
      const allowedCategories: RoofDocumentCategory[] = [
        'Inspection Photo',
        'Aerial Report',
        'Insurance Scope',
        'Estimate PDF',
      ];
      const safeCategory = allowedCategories.includes(category) ? category : 'Inspection Photo';
      const document = await uploadWorkspaceDocument(req.authUser!.workspaceId, {
        fileName: String(fileName),
        mimeType: String(mimeType),
        base64Data: String(base64Data),
        category: safeCategory,
        uploadedBy: req.authUser?.name || 'Operator',
        clientId: clientId ? String(clientId) : undefined,
        bookingId: bookingId ? String(bookingId) : undefined,
        leadId: leadId ? String(leadId) : undefined,
      });
      res.status(201).json({ document });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Upload failed';
      if (msg.startsWith('VALIDATION:')) {
        res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
        return;
      }
      console.error('Upload document error:', error);
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/storage/documents/:id/download', async (req: AuthenticatedRequest, res) => {
    try {
      const download = await getWorkspaceDocumentDownload(req.authUser!.workspaceId, req.params.id);
      if (!download) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (req.query['mode'] === 'url') {
        res.json({
          signedUrl: download.signedUrl ?? `/api/storage/documents/${encodeURIComponent(req.params.id)}/download`,
        });
        return;
      }
      if (download.signedUrl) {
        res.redirect(download.signedUrl);
        return;
      }
      if (download.localFilePath) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.download(download.localFilePath, download.record.fileName);
        return;
      }
      res.status(404).json({ error: 'Document file missing.' });
    } catch (error) {
      console.error('Download document error:', error);
      res.status(500).json({ error: 'Failed to retrieve document.' });
    }
  });

  app.delete('/api/storage/documents/:id', async (req: AuthenticatedRequest, res) => {
    try {
      await deleteWorkspaceDocument(req.authUser!.workspaceId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete document error:', error);
      res.status(500).json({ error: 'Failed to remove document' });
    }
  });

  app.post('/api/vector/search', async (req: AuthenticatedRequest, res) => {
    try {
      const query = String(req.body?.query ?? '').trim();
      if (!query) {
        res.status(400).json({ error: 'Semantic search query is required.' });
        return;
      }
      const limit = Math.min(25, Math.max(1, Number(req.body?.limit ?? 8)));
      const result = await searchWorkspaceLeadsSemantic(req.authUser!.workspaceId, query, limit);
      res.json(result);
    } catch (error) {
      console.error('Vector search error:', error);
      res.status(500).json({ error: 'Semantic search failed' });
    }
  });

  app.post('/api/vector/index/:leadId', async (req: AuthenticatedRequest, res) => {
    try {
      const workspaceId = req.authUser!.workspaceId;
      const state = await getBootstrapState(workspaceId);
      const lead = state.leads.find((l) => l.id === req.params.leadId);
      if (!lead) {
        res.status(404).json({ error: 'Lead not found' });
        return;
      }
      await syncLeadToSupabase(workspaceId, lead);
      res.json({ ok: true, leadId: lead.id });
    } catch (error) {
      console.error('Vector index error:', error);
      res.status(500).json({ error: 'Failed to index lead vector' });
    }
  });

  app.get('/api/queue', async (req: AuthenticatedRequest, res) => {
    try {
      const snapshot = await getQueueSnapshot(req.authUser!.workspaceId);
      res.json(snapshot);
    } catch (error) {
      console.error('Queue inspect error:', error);
      res.status(500).json({ error: 'Failed to read job queue' });
    }
  });

  app.post('/api/queue/enqueue', async (req: AuthenticatedRequest, res) => {
    try {
      const jobType = String(req.body?.jobType ?? 'ai_lead_outreach');
      const payload = (req.body?.payload ?? {}) as Record<string, unknown>;
      const delaySeconds = Number(req.body?.delaySeconds ?? 0);
      const job = await enqueueWorkspaceJob(req.authUser!.workspaceId, jobType, payload, delaySeconds);
      res.status(201).json({ job });
    } catch (error) {
      console.error('Queue enqueue error:', error);
      res.status(500).json({ error: 'Failed to enqueue job' });
    }
  });

  app.post('/api/queue/process', async (req: AuthenticatedRequest, res) => {
    try {
      const batchSize = Math.min(25, Math.max(1, Number(req.body?.batchSize ?? 10)));
      const result = await processWorkspaceQueue(req.authUser!.workspaceId, batchSize);
      res.json(result);
    } catch (error) {
      console.error('Queue process error:', error);
      res.status(500).json({ error: 'Failed to process queue' });
    }
  });

  app.post('/api/cron/run', async (req: AuthenticatedRequest, res) => {
    try {
      const result = await triggerWorkspaceCron(req.authUser!.workspaceId);
      res.json(result);
    } catch (error) {
      console.error('Cron run error:', error);
      res.status(500).json({ error: 'Failed to run scheduled rollup' });
    }
  });

  app.post('/api/edge/:fnName', async (req: AuthenticatedRequest, res) => {
    try {
      const workspaceId = req.authUser!.workspaceId;
      const fnName = req.params.fnName;
      if (
        fnName !== 'roark-ai-engine' &&
        fnName !== 'roark-lead-dispatcher' &&
        fnName !== 'roark-queue-worker' &&
        fnName !== 'roark-cron-rollup'
      ) {
        res.status(404).json({ error: 'Unknown Edge Function' });
        return;
      }

      const remote = await invokeSupabaseEdgeFunction(fnName, {
        ...(req.body ?? {}),
        workspace_id: workspaceId,
      });
      if (remote.invokedRemote) {
        res.json({ mode: 'supabase-edge', data: remote.data });
        return;
      }

      if (fnName === 'roark-ai-engine') {
        if (req.body?.action === 'draft_reply' && req.body?.thread_id) {
          const drafted = await draftThreadAiReply(
            workspaceId,
            String(req.body.thread_id),
            req.body.channel === 'Email' ? 'Email' : 'SMS',
          );
          res.json({ mode: 'local-edge-parity', data: drafted });
          return;
        }
        res.json({ mode: 'local-edge-parity', data: await triggerAiFollowup(workspaceId) });
        return;
      }
      if (fnName === 'roark-queue-worker') {
        res.json({ mode: 'local-edge-parity', data: await processWorkspaceQueue(workspaceId, 10) });
        return;
      }
      if (fnName === 'roark-cron-rollup') {
        res.json({ mode: 'local-edge-parity', data: await triggerWorkspaceCron(workspaceId) });
        return;
      }
      const query = String(req.body?.query ?? '');
      if (req.body?.action === 'semantic_search' && query) {
        res.json({
          mode: 'local-edge-parity',
          data: await searchWorkspaceLeadsSemantic(
            workspaceId,
            query,
            Number(req.body?.limit ?? 8),
          ),
        });
        return;
      }
      const job = await enqueueWorkspaceJob(workspaceId, 'ai_lead_outreach', req.body ?? {});
      res.json({ mode: 'local-edge-parity', data: { ok: true, job } });
    } catch (error) {
      console.error('Edge function dispatch error:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Edge execution failed' });
    }
  });

  app.post('/api/ai/reply-draft', async (req: AuthenticatedRequest, res) => {
    try {
      const threadId = String(req.body?.threadId ?? '').trim();
      const channel = req.body?.channel === 'Email' ? 'Email' : 'SMS';
      if (!threadId) {
        res.status(400).json({ error: 'threadId is required.' });
        return;
      }
      const result = await draftThreadAiReply(req.authUser!.workspaceId, threadId, channel);
      res.json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to generate AI draft.';
      const isUnavailable =
        msg.includes('not configured') ||
        msg.toLowerCase().includes('temporarily') ||
        msg.toLowerCase().includes('unavailable');
      res.status(isUnavailable ? 503 : 500).json({ error: msg });
    }
  });

  app.post('/api/leads', async (req: AuthenticatedRequest, res) => {
    try {
      const {
        name,
        phone,
        email,
        address,
        city,
        jobValue,
        roarkScore,
        stage,
        source,
        roofSummary,
        insuranceCarrier,
        assignedRep,
      } = req.body ?? {};
      if (!name || !address || !city) {
        res.status(400).json({ error: 'Name, address, and city are required.' });
        return;
      }
      const result = await createLead(req.authUser!.workspaceId, {
        name: String(name),
        phone: String(phone || '(555) 010-0194'),
        email: String(email || 'homeowner@example.com'),
        address: String(address),
        city: String(city),
        jobValue: Number(jobValue) || 22500,
        roarkScore: Math.min(100, Math.max(1, Number(roarkScore) || 82)),
        stage: PIPELINE_STAGES.includes(stage) ? stage : 'New',
        source: source || 'Storm Reactivation',
        roofSummary: String(roofSummary || 'Hail damage inspection requested'),
        insuranceCarrier: String(insuranceCarrier || 'State Farm'),
        speedToLeadSeconds: 11,
        assignedRep: String(assignedRep || req.authUser?.name || 'Operator'),
        avatarColor: '#3B82F6',
      });
      res.status(201).json(result);
    } catch (error) {
      console.error('Create lead error:', error);
      res.status(500).json({ error: 'Failed to create lead' });
    }
  });

  app.patch('/api/leads/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (body.stage !== undefined && !PIPELINE_STAGES.includes(body.stage as PipelineStage)) {
        res.status(400).json({ error: 'Invalid pipeline stage' });
        return;
      }
      const state = await updateLeadDetails(req.authUser!.workspaceId, req.params.id, {
        name: typeof body.name === 'string' ? body.name : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
        address: typeof body.address === 'string' ? body.address : undefined,
        city: typeof body.city === 'string' ? body.city : undefined,
        jobValue: body.jobValue !== undefined ? Number(body.jobValue) : undefined,
        roarkScore: body.roarkScore !== undefined ? Number(body.roarkScore) : undefined,
        stage: body.stage as PipelineStage | undefined,
        source: body.source as LeadSource | undefined,
        roofSummary: typeof body.roofSummary === 'string' ? body.roofSummary : undefined,
        insuranceCarrier:
          typeof body.insuranceCarrier === 'string' ? body.insuranceCarrier : undefined,
        assignedRep: typeof body.assignedRep === 'string' ? body.assignedRep : undefined,
      });
      res.json(state);
    } catch (error) {
      console.error('Update lead error:', error);
      res.status(500).json({ error: 'Failed to update lead' });
    }
  });

  app.delete('/api/leads/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await deleteLead(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Delete lead error:', error);
      res.status(500).json({ error: 'Failed to delete lead' });
    }
  });

  app.post('/api/leads/:id/convert-booking', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.date || !body.timeSlot) {
        res.status(400).json({ error: 'Date and time window are required.' });
        return;
      }
      const state = await convertLeadToBooking(req.authUser!.workspaceId, req.params.id, {
        date: String(body.date),
        timeSlot: String(body.timeSlot),
        inspectorName: String(body.inspectorName || req.authUser?.name || 'Operator'),
        inspectionType: body.inspectionType || 'Hail Claim Audit',
        notes: typeof body.notes === 'string' ? body.notes : undefined,
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Convert lead to booking error:', error);
      res.status(500).json({ error: 'Failed to schedule inspection from lead' });
    }
  });

  app.post('/api/clients', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.name || !body.propertyAddress) {
        res.status(400).json({ error: 'Client name and property address are required.' });
        return;
      }
      const state = await createClientRecord(req.authUser!.workspaceId, {
        name: String(body.name),
        propertyAddress: String(body.propertyAddress),
        city: String(body.city || 'Plano, TX'),
        phone: String(body.phone || '(972) 555-0122'),
        email: String(body.email || 'client@example.com'),
        roofType: String(body.roofType || 'Architectural Asphalt Shingle'),
        roofAgeYears: Number(body.roofAgeYears) || 14,
        squareFootage: Number(body.squareFootage) || 3000,
        lifetimeValue: Number(body.lifetimeValue) || 24000,
        claimStatus: body.claimStatus || 'Inspection Scheduled',
        carrier: String(body.carrier || 'State Farm'),
        lastServiceDate: String(body.lastServiceDate || new Date().toISOString().slice(0, 10)),
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Create client error:', error);
      res.status(500).json({ error: 'Failed to create client' });
    }
  });

  app.patch('/api/clients/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      const state = await updateClientRecord(req.authUser!.workspaceId, req.params.id, {
        name: typeof body.name === 'string' ? body.name.trim() : undefined,
        propertyAddress:
          typeof body.propertyAddress === 'string' ? body.propertyAddress.trim() : undefined,
        city: typeof body.city === 'string' ? body.city.trim() : undefined,
        phone: typeof body.phone === 'string' ? body.phone.trim() : undefined,
        email: typeof body.email === 'string' ? body.email.trim() : undefined,
        roofType: typeof body.roofType === 'string' ? body.roofType.trim() : undefined,
        roofAgeYears: body.roofAgeYears !== undefined ? Number(body.roofAgeYears) : undefined,
        squareFootage: body.squareFootage !== undefined ? Number(body.squareFootage) : undefined,
        lifetimeValue: body.lifetimeValue !== undefined ? Number(body.lifetimeValue) : undefined,
        claimStatus: body.claimStatus,
        carrier: typeof body.carrier === 'string' ? body.carrier.trim() : undefined,
      });
      res.json(state);
    } catch (error) {
      console.error('Update client error:', error);
      res.status(500).json({ error: 'Failed to update client' });
    }
  });

  app.delete('/api/clients/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await deleteClientRecord(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Delete client error:', error);
      res.status(500).json({ error: 'Failed to delete client' });
    }
  });

  app.post('/api/bookings', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.homeownerName || !body.address || !body.date) {
        res.status(400).json({ error: 'Homeowner, address, and date are required.' });
        return;
      }
      const state = await createBooking(req.authUser!.workspaceId, {
        homeownerName: String(body.homeownerName),
        address: String(body.address),
        city: String(body.city || 'Plano, TX'),
        date: String(body.date),
        timeSlot: String(body.timeSlot || '10:00 AM - 11:00 AM'),
        inspectorName: String(body.inspectorName || req.authUser?.name || 'Operator'),
        inspectionType: body.inspectionType || 'Hail Claim Audit',
        estimatedValue: Number(body.estimatedValue) || 25000,
        status: 'Confirmed',
        notes: String(body.notes || ''),
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Create booking error:', error);
      res.status(500).json({ error: 'Failed to create booking' });
    }
  });

  app.patch('/api/bookings/bulk', async (req: AuthenticatedRequest, res) => {
    try {
      const { ids, status, inspectorName } = req.body ?? {};
      if (!Array.isArray(ids) || ids.length === 0) {
        res.status(400).json({ error: 'Booking ids are required.' });
        return;
      }
      const state = await bulkUpdateBookings(req.authUser!.workspaceId, ids.map(String), {
        status,
        inspectorName,
      });
      res.json(state);
    } catch (error) {
      console.error('Bulk update bookings error:', error);
      res.status(500).json({ error: 'Failed to bulk update bookings' });
    }
  });

  app.patch('/api/bookings/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const { status, date, timeSlot, inspectorName, notes } = req.body ?? {};
      const state = await updateBooking(req.authUser!.workspaceId, req.params.id, {
        status,
        date,
        timeSlot,
        inspectorName,
        notes,
      });
      res.json(state);
    } catch (error) {
      console.error('Update booking error:', error);
      res.status(500).json({ error: 'Failed to update booking' });
    }
  });

  app.delete('/api/bookings/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await deleteBooking(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Delete booking error:', error);
      res.status(500).json({ error: 'Failed to delete booking' });
    }
  });

  app.post('/api/threads', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.leadName || !body.initialMessage) {
        res.status(400).json({ error: 'Lead name and initial message are required.' });
        return;
      }
      const state = await createUniboxThread(req.authUser!.workspaceId, {
        leadName: String(body.leadName),
        address: String(body.address || 'Property on file'),
        city: String(body.city || 'Primary Market'),
        channel: body.channel === 'Email' || body.channel === 'Voice AI' ? body.channel : 'SMS',
        jobValue: Number(body.jobValue) || 24000,
        initialMessage: String(body.initialMessage),
        stage: PIPELINE_STAGES.includes(body.stage) ? body.stage : 'AI Outbound',
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Create thread error:', error);
      res.status(500).json({ error: 'Failed to start conversation' });
    }
  });

  app.post('/api/threads/:id/messages', async (req: AuthenticatedRequest, res) => {
    try {
      const body = String(req.body?.body ?? '').trim();
      const channel = req.body?.channel || 'SMS';
      if (!body) {
        res.status(400).json({ error: 'Message body is required.' });
        return;
      }
      const state = await appendThreadMessage(req.authUser!.workspaceId, req.params.id, body, channel);
      res.json(state);
    } catch (error) {
      console.error('Append message error:', error);
      res.status(500).json({ error: 'Failed to send message' });
    }
  });

  app.post('/api/threads/:id/read', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await markThreadRead(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Mark thread read error:', error);
      res.status(500).json({ error: 'Failed to mark thread read' });
    }
  });

  app.post('/api/ledger', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.leadName || !body.bookedDate) {
        res.status(400).json({ error: 'Homeowner name and booked date are required.' });
        return;
      }
      const jobValue = Math.max(0, Number(body.jobValue) || 0);
      const roarkFee =
        body.roarkFee !== undefined ? Math.max(0, Number(body.roarkFee)) : Math.max(299, Math.round(jobValue * 0.02));
      const state = await upsertLedgerRow(req.authUser!.workspaceId, {
        leadName: String(body.leadName),
        city: String(body.city || 'Primary Market'),
        originalStatus: String(body.originalStatus || 'CRM Reactivated'),
        aiCallDate: String(body.aiCallDate || body.bookedDate),
        bookedDate: String(body.bookedDate),
        jobValue,
        roarkFee,
        status: (body.status as LedgerStatus) || 'Inspection Booked',
        leadSource: (body.leadSource as LeadSource) || 'Storm Reactivation',
        roofNotes: String(body.roofNotes || ''),
        isFeaturedRoi: Boolean(body.isFeaturedRoi),
      });
      res.status(201).json(state);
    } catch (error) {
      console.error('Create ledger row error:', error);
      res.status(500).json({ error: 'Failed to add revenue ledger entry' });
    }
  });

  app.patch('/api/ledger/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const workspaceId = req.authUser!.workspaceId;
      const current = await getBootstrapState(workspaceId);
      const existing = current.ledger.find((r) => r.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Ledger row not found' });
        return;
      }
      const body = req.body ?? {};
      const nextJobValue = body.jobValue !== undefined ? Math.max(0, Number(body.jobValue)) : existing.jobValue;
      const state = await upsertLedgerRow(workspaceId, {
        ...existing,
        leadName: typeof body.leadName === 'string' ? body.leadName : existing.leadName,
        city: typeof body.city === 'string' ? body.city : existing.city,
        status: (body.status as LedgerStatus) || existing.status,
        jobValue: nextJobValue,
        roarkFee: body.roarkFee !== undefined ? Math.max(0, Number(body.roarkFee)) : existing.roarkFee,
        roofNotes: typeof body.roofNotes === 'string' ? body.roofNotes : existing.roofNotes,
      });
      res.json(state);
    } catch (error) {
      console.error('Update ledger row error:', error);
      res.status(500).json({ error: 'Failed to update revenue ledger entry' });
    }
  });

  app.delete('/api/ledger/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await deleteLedgerRow(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Delete ledger row error:', error);
      res.status(500).json({ error: 'Failed to delete revenue ledger entry' });
    }
  });

  app.post('/api/ai/trigger-followup', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await triggerAiFollowup(req.authUser!.workspaceId);
      res.json(state);
    } catch (error) {
      console.error('AI trigger error:', error);
      res.status(500).json({ error: 'Failed to run AI follow-up' });
    }
  });

  app.patch('/api/settings/profile', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await updateProfileSettings(
        req.authUser!.workspaceId,
        req.authUser!.id,
        req.body ?? {},
      );
      res.json(state);
    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  app.patch('/api/settings/integrations/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await toggleIntegration(
        req.authUser!.workspaceId,
        req.params.id,
        Boolean(req.body?.connected),
      );
      res.json(state);
    } catch (error) {
      console.error('Toggle integration error:', error);
      res.status(500).json({ error: 'Failed to update integration' });
    }
  });

  app.post('/api/settings/integrations/:id/sync', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await syncIntegrationNow(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Sync integration error:', error);
      res.status(500).json({ error: 'Failed to sync integration' });
    }
  });

  app.post('/api/settings/team', async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.name || !body.email) {
        res.status(400).json({ error: 'Team member name and email are required.' });
        return;
      }
      const state = await upsertTeamMember(req.authUser!.workspaceId, {
        id: body.id,
        name: String(body.name),
        email: String(body.email),
        role: body.role || 'Inspection',
        territory: String(body.territory || 'Primary Market'),
        activeJobs: Number(body.activeJobs) || 0,
        closeRate: Number(body.closeRate) || 65,
        status: body.status || 'Active',
      });
      res.json(state);
    } catch (error) {
      console.error('Upsert team error:', error);
      res.status(500).json({ error: 'Failed to save team member' });
    }
  });

  app.delete('/api/settings/team/:id', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await removeTeamMember(req.authUser!.workspaceId, req.params.id);
      res.json(state);
    } catch (error) {
      console.error('Delete team error:', error);
      res.status(500).json({ error: 'Failed to remove team member' });
    }
  });

  app.patch('/api/settings/billing', async (req: AuthenticatedRequest, res) => {
    try {
      const state = await updateBillingSettings(req.authUser!.workspaceId, req.body ?? {});
      res.json(state);
    } catch (error) {
      console.error('Update billing error:', error);
      res.status(500).json({ error: 'Failed to update billing' });
    }
  });

  // Background queue worker tick (delegates to Supabase pgmq/Edge when configured)
  const workerInterval = setInterval(() => {
    processWorkspaceQueue(undefined, 10).catch((err) => {
      console.warn('Background queue tick warning:', err);
    });
  }, 60_000);
  workerInterval.unref();

  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Roark server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
