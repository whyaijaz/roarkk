import { GoogleGenAI, Type } from '@google/genai';
import type { Lead, UniboxThread } from '../types/roark.ts';
import type { SemanticLeadMatch } from './supabaseBackbone.ts';
import { buildDeterministicEmbedding } from '../utils/vector.ts';

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey = '';

const TEXT_MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

function getConfiguredGeminiKey(): string | null {
  const key = process.env['GEMINI_API_KEY']?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function formatGeminiError(error: unknown): Error {
  const rawMsg = error instanceof Error ? error.message : String(error ?? 'AI request failed.');
  if (rawMsg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg) as { error?: { code?: number; message?: string; status?: string } };
      const inner = parsed?.error;
      if (inner?.message) {
        return new Error(
          inner.code === 503 || inner.status === 'UNAVAILABLE'
            ? `AI service is temporarily busy: ${inner.message}`
            : inner.message,
        );
      }
    } catch {
      // Fall through to plain message
    }
  }
  return error instanceof Error ? error : new Error(rawMsg);
}

function isTransientAiError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('UNAVAILABLE') ||
    msg.toLowerCase().includes('high demand') ||
    msg.toLowerCase().includes('temporarily')
  );
}

async function generateJsonWithFallback(params: {
  contents: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
}): Promise<string> {
  const ai = getGeminiClient();
  let lastError: unknown = null;

  for (let i = 0; i < TEXT_MODEL_CANDIDATES.length; i += 1) {
    const model = TEXT_MODEL_CANDIDATES[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      });
      const raw = (response.text ?? '').trim();
      if (!raw) {
        throw new Error('Empty response returned from Gemini AI.');
      }
      return raw;
    } catch (error) {
      lastError = error;
      if (!isTransientAiError(error)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  throw formatGeminiError(lastError);
}

export async function embedText768(text: string): Promise<number[]> {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) {
    return buildDeterministicEmbedding(text);
  }
  try {
    const ai = getGeminiClient();
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: text,
      config: { outputDimensionality: 768 },
    });
    const values = result.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length === 768) {
      return values;
    }
  } catch {
    // Keep non-blocking indexing deterministic when offline or key-restricted
  }
  return buildDeterministicEmbedding(text);
}

export async function draftUniboxReplyWithGemini(input: {
  thread: UniboxThread;
  channel: 'SMS' | 'Email';
  similarDeals: SemanticLeadMatch[];
}): Promise<{ draft: string; rationale: string; suggestedSlot: string }> {
  const recentTranscript = input.thread.messages
    .slice(-6)
    .map((m) => `${m.sender} (${m.channel}): ${m.body}`)
    .join('\n');

  const prompt = `Homeowner: ${input.thread.leadName} (${input.thread.address}, ${input.thread.city})
Pipeline Stage: ${input.thread.stage}
Estimated Job Value: $${input.thread.jobValue}
Reply Channel: ${input.channel}
AI Briefing: ${input.thread.aiSummary}
Recent Transcript:
${recentTranscript}

Semantically similar closed/active jobs (pgvector):
${JSON.stringify(input.similarDeals)}`;

  const raw = await generateJsonWithFallback({
    contents: prompt,
    systemInstruction:
      'You are Roark, a senior roofing revenue recovery coordinator. Write a concise, helpful, realistic reply in the requested channel (SMS under 320 characters, or crisp Email) that moves the homeowner toward confirming a roof inspection or signing their estimate. Never invent fake discounts or unverified credentials.',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        draft: {
          type: Type.STRING,
          description: 'Ready-to-send reply message for the homeowner.',
        },
        rationale: {
          type: Type.STRING,
          description: 'Short operational rationale explaining the suggested angle.',
        },
        suggestedSlot: {
          type: Type.STRING,
          description: 'Concrete proposed inspection window or follow-up step.',
        },
      },
      required: ['draft', 'rationale', 'suggestedSlot'],
    },
  });

  const parsed = JSON.parse(raw) as {
    draft?: string;
    rationale?: string;
    suggestedSlot?: string;
  };
  if (!parsed.draft) {
    throw new Error('Gemini AI did not produce a valid draft.');
  }
  return {
    draft: parsed.draft,
    rationale: parsed.rationale ?? '',
    suggestedSlot: parsed.suggestedSlot ?? '',
  };
}

export async function generateFollowupBriefWithGemini(lead: Lead): Promise<{
  headline: string;
  outreachMessage: string;
}> {
  const raw = await generateJsonWithFallback({
    contents: `Homeowner: ${lead.name} in ${lead.city}
Stage: ${lead.stage}
Job Value: $${lead.jobValue}
Carrier: ${lead.insuranceCarrier}
Summary: ${lead.roofSummary}`,
    systemInstruction:
      'Create a crisp 1-line CRM activity headline and a short personalized SMS follow-up message for this roofing homeowner.',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        headline: { type: Type.STRING },
        outreachMessage: { type: Type.STRING },
      },
      required: ['headline', 'outreachMessage'],
    },
  });

  const parsed = JSON.parse(raw) as { headline?: string; outreachMessage?: string };
  return {
    headline: parsed.headline || `AI dispatched follow-up for ${lead.name}`,
    outreachMessage: parsed.outreachMessage || `Hi ${lead.name.split(' ')[0]}, checking in on your roof inspection.`,
  };
}
