export const VECTOR_DIMENSION = 768;

/**
 * Generates a deterministic, unit-normalized 768-dimensional semantic embedding
 * using character n-gram & token projection hashing. Used both as a fast local
 * pgvector fallback and when external embedding APIs are unconfigured.
 */
export function buildDeterministicEmbedding(text: string): number[] {
  const vec = new Array<number>(VECTOR_DIMENSION).fill(0);
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
  if (!normalized) return vec;

  const tokens = normalized.split(/\s+/).filter(Boolean);
  const features: string[] = [];

  for (const token of tokens) {
    features.push(`t:${token}`);
    if (token.length >= 3) {
      for (let i = 0; i <= token.length - 3; i += 1) {
        features.push(`g:${token.slice(i, i + 3)}`);
      }
    }
  }
  for (let i = 0; i < tokens.length - 1; i += 1) {
    features.push(`b:${tokens[i]}_${tokens[i + 1]}`);
  }

  for (const feat of features) {
    let h1 = 2166136261;
    let h2 = 16777619;
    for (let i = 0; i < feat.length; i += 1) {
      const code = feat.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 16777619);
      h2 = Math.imul(h2 ^ code, 2654435761);
    }
    const idx = (h1 >>> 0) % VECTOR_DIMENSION;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    const weight = feat.startsWith('t:') ? 1.5 : feat.startsWith('b:') ? 1.25 : 0.65;
    vec[idx] += sign * weight;
  }

  let normSq = 0;
  for (let i = 0; i < VECTOR_DIMENSION; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;

  for (let i = 0; i < VECTOR_DIMENSION; i += 1) {
    vec[i] = Number((vec[i] / norm).toFixed(6));
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom === 0) return 0;
  return dot / denom;
}

export interface VectorSearchCandidate<T> {
  item: T;
  text: string;
  embedding?: number[];
}

export interface VectorSearchHit<T> {
  item: T;
  similarity: number;
}

export function rankSemanticMatches<T>(
  query: string,
  candidates: VectorSearchCandidate<T>[],
  options: { limit?: number; threshold?: number } = {},
): VectorSearchHit<T>[] {
  const limit = options.limit ?? 8;
  const threshold = options.threshold ?? 0.08;
  const queryVec = buildDeterministicEmbedding(query);

  return candidates
    .map((candidate) => {
      const vec = candidate.embedding ?? buildDeterministicEmbedding(candidate.text);
      const similarity = cosineSimilarity(queryVec, vec);
      return {
        item: candidate.item,
        similarity: Number(similarity.toFixed(4)),
      };
    })
    .filter((hit) => hit.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}
