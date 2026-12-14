import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuthProvider, AuthUser } from '../utils/auth.ts';

export interface StoredAuthUser extends AuthUser {
  passwordHash: string;
  authProvider: AuthProvider;
  googleSub?: string;
  createdAt: string;
}

export interface SessionTokenPayload {
  sub: string;
  workspaceId: string;
  email: string;
  jti: string;
  exp: number;
}

export const AUTH_SESSION_COOKIE_NAME = 'roark_auth_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const AUTH_KEY_PATH = path.resolve(process.cwd(), '.roark-auth.key');

function resolveSessionSecret(): string {
  const fromEnv =
    process.env['ROARK_AUTH_SECRET']?.trim() ||
    process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim();
  if (fromEnv) return fromEnv;

  try {
    const existing = fs.readFileSync(AUTH_KEY_PATH, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // Key file not created yet
  }

  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(AUTH_KEY_PATH, generated, { mode: 0o600 });
  } catch {
    // Fallback to in-memory secret if filesystem is read-only
  }
  return generated;
}

const SESSION_SECRET = resolveSessionSecret();
const revokedTokens = new Map<string, number>();

function pruneRevokedTokens(now: number) {
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) {
      revokedTokens.delete(jti);
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function signData(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
}

export function issueBearerToken(user: AuthUser): string {
  const payload: SessionTokenPayload = {
    sub: user.id,
    workspaceId: user.workspaceId || 'ws-default',
    email: user.email,
    jti: crypto.randomUUID(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signData(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifyRawToken(token?: string): SessionTokenPayload | null {
  if (!token) return null;
  const trimmed = token.trim();
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0) return null;

  const encodedPayload = trimmed.slice(0, dotIndex);
  const providedSig = trimmed.slice(dotIndex + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = signData(encodedPayload);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as SessionTokenPayload;
    const now = Date.now();
    if (!parsed?.sub || !parsed?.jti || typeof parsed.exp !== 'number' || parsed.exp <= now) {
      return null;
    }
    pruneRevokedTokens(now);
    if (revokedTokens.has(parsed.jti)) {
      return null;
    }
    if (!parsed.workspaceId) {
      parsed.workspaceId = 'ws-default';
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifyBearerToken(authHeader?: string): SessionTokenPayload | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return verifyRawToken(authHeader.slice('Bearer '.length));
}

export function revokeSessionToken(payload: SessionTokenPayload): void {
  pruneRevokedTokens(Date.now());
  revokedTokens.set(payload.jti, payload.exp);
}

export function toPublicAuthUser(user: StoredAuthUser): AuthUser {
  return {
    id: user.id,
    workspaceId: user.workspaceId || 'ws-default',
    name: user.name,
    email: user.email,
    companyName: user.companyName,
    roleTitle: user.roleTitle,
    avatarId: user.avatarId,
    authProvider: user.authProvider ?? 'email',
  };
}
