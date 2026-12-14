import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-roark-edge-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

export function createSupabaseAdmin() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Secrets.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Edge Secrets accessor: backend integration credentials live strictly in
 * Supabase Edge Function Secrets (`supabase secrets set`), never in SQL tables.
 */
export function getEdgeSecret(name: string): string | null {
  const val = Deno.env.get(name)?.trim();
  if (!val || val === 'MY_GEMINI_API_KEY') return null;
  return val;
}

function timingSafeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyEdgeAuth(
  req: Request,
  supabase: ReturnType<typeof createSupabaseAdmin>,
): Promise<{ authorized: boolean; userId?: string }> {
  const edgeSecret = getEdgeSecret('ROARK_EDGE_SECRET');
  const providedSecret = req.headers.get('x-roark-edge-secret')?.trim();
  if (edgeSecret && providedSecret && timingSafeEquals(providedSecret, edgeSecret)) {
    return { authorized: true };
  }

  const serviceKey = getEdgeSecret('SUPABASE_SERVICE_ROLE_KEY');
  const authHeader = req.headers.get('authorization')?.trim() ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (serviceKey && token && timingSafeEquals(token, serviceKey)) {
    return { authorized: true };
  }

  if (token) {
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user) {
      return { authorized: true, userId: data.user.id };
    }
  }

  return { authorized: false };
}

export async function generateEmbedding768(text: string): Promise<number[]> {
  const geminiKey = getEdgeSecret('GEMINI_API_KEY');
  if (geminiKey) {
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
        const json = await resp.json();
        const values = json?.embedding?.values;
        if (Array.isArray(values) && values.length === 768) {
          return values;
        }
      }
    } catch {
      // Fall back to deterministic 768-dim projection when offline
    }
  }

  const vec = new Array<number>(768).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  for (const token of tokens) {
    let h1 = 2166136261;
    let h2 = 16777619;
    for (let i = 0; i < token.length; i += 1) {
      const c = token.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 16777619);
      h2 = Math.imul(h2 ^ c, 2654435761);
    }
    vec[(h1 >>> 0) % 768] += (h2 & 1) === 0 ? 1.5 : -1.5;
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return norm > 0 ? vec.map((v) => Number((v / norm).toFixed(6))) : vec;
}

export async function callGeminiJson<T>(
  prompt: string,
  systemInstruction: string,
  responseSchema: Record<string, unknown>,
): Promise<T> {
  const geminiKey = getEdgeSecret('GEMINI_API_KEY');
  if (!geminiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Supabase Edge Secrets.');
  }

  const candidates = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let lastMessage = 'Gemini AI service is temporarily unavailable.';

  for (const model of candidates) {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'aistudio-build',
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema,
          },
        }),
      },
    );

    if (resp.ok) {
      const json = await resp.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error('Empty response returned from Gemini AI model.');
      }
      return JSON.parse(rawText) as T;
    }

    const errText = await resp.text().catch(() => '');
    lastMessage = errText || resp.statusText;
    if (resp.status !== 503 && resp.status !== 429) {
      break;
    }
  }

  throw new Error(`Gemini AI unavailable: ${lastMessage}`);
}
