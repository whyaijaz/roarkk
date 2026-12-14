import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VECTOR_DIMENSION,
  buildDeterministicEmbedding,
  cosineSimilarity,
  rankSemanticMatches,
} from './vector.ts';

test('buildDeterministicEmbedding produces normalized 768-dimension vector', () => {
  const vec = buildDeterministicEmbedding('Hail damage State Farm architectural shingle roof');
  assert.equal(vec.length, VECTOR_DIMENSION);
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  assert.ok(Math.abs(norm - 1) < 0.01, `expected unit norm, got ${norm}`);
});

test('rankSemanticMatches ranks relevant roofing claims above unrelated text', () => {
  const results = rankSemanticMatches('State Farm hail damage shingle', [
    {
      item: { id: 'l1' },
      text: 'Marcus Vance Plano TX Hail damage 14-year shingle State Farm insurance claim',
    },
    {
      item: { id: 'l2' },
      text: 'Commercial TPO flat membrane warehouse leak Dallas',
    },
  ]);

  assert.ok(results.length >= 1);
  assert.equal(results[0]?.item.id, 'l1');
  assert.ok(cosineSimilarity(
    buildDeterministicEmbedding('hail damage'),
    buildDeterministicEmbedding('hail damage roof'),
  ) > 0.5);
});
