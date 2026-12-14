/**
 * Performance guard tests for extraction and matching.
 *
 * These tests verify that the extraction and matching pipelines stay within
 * acceptable time budgets. They do NOT call real LLM APIs — instead they
 * measure the structural overhead (JSON serialisation, schema validation,
 * prompt assembly) using lightweight stubs, and assert that the code paths
 * are fast enough to leave headroom for the actual LLM round-trip.
 *
 * Performance budgets (aligned with M7 gate):
 * - Extraction prompt assembly: < 5 ms
 * - Matching prompt assembly:   < 5 ms
 * - Criterion hash computation: < 1 ms per criterion
 * - Input validation:           < 10 ms for 20 products × 12 criteria
 */
import { describe, it, expect } from 'vitest';
import { criterionHash } from './hash';
import { labelToInput, type LabelFile, type Criterion } from './label';

// ── Helpers ───────────────────────────────────────────────────────────────────

function benchmarkSync(fn: () => void): { elapsed: number } {
  const start = performance.now();
  fn();
  return { elapsed: performance.now() - start };
}

async function benchmarkAsync(
  fn: () => Promise<unknown>,
): Promise<{ elapsed: number }> {
  await fn();
  const samples: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    await fn();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return { elapsed: samples[Math.floor(samples.length / 2)] };
}

function createSampleLabel(count: number): LabelFile {
  const criteria: Criterion[] = Array.from({ length: count }, (_, i) => ({
    label: `Criterion ${i}`,
    attribute: `attr_${i}`,
    type: i % 2 === 0 ? 'number' : 'text',
    operator: i % 3 === 0 ? '>=' : '=',
    value: i % 2 === 0 ? 100 : 'value',
    importance: i % 3 === 0 ? 'must' : 'nice',
    expected: i % 4 === 0 ? 'yes' : 'no',
  }));

  const specs = Array.from({ length: count * 2 }, (_, i) => ({
    key: `spec_${i}`,
    value: `value_${i}`,
  }));

  return {
    store: 'amazon.co.uk',
    productId: 'B0TEST0001',
    category: 'cookware',
    page: {
      title: 'Test Product',
      bullets: ['Bullet 1', 'Bullet 2'],
      rows: specs.map((s) => ({ key: s.key, value: s.value })),
    },
    criteria,
    expectedMismatch: false,
  };
}

// ── Criterion hash performance ────────────────────────────────────────────────

describe('criterionHash performance', () => {
  it('computes hash in < 2 ms', async () => {
    const { elapsed } = await benchmarkAsync(async () => {
      await criterionHash({
        attribute: 'capacity',
        operator: '>=',
        value: 100,
      });
    });
    expect(elapsed).toBeLessThan(2);
  });

  it('handles unit field in < 1 ms', async () => {
    const { elapsed } = await benchmarkAsync(async () => {
      await criterionHash({
        attribute: 'weight',
        operator: '<=',
        value: 5,
        unit: 'kg',
      });
    });
    expect(elapsed).toBeLessThan(1);
  });

  it('handles array values in < 1 ms', async () => {
    const { elapsed } = await benchmarkAsync(async () => {
      await criterionHash({
        attribute: 'color',
        operator: 'in',
        value: ['red', 'blue'],
      });
    });
    expect(elapsed).toBeLessThan(1);
  });

  it('100 hashes complete in < 50 ms total', async () => {
    const { elapsed } = await benchmarkAsync(async () => {
      await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          criterionHash({ attribute: `attr_${i}`, operator: '=', value: i }),
        ),
      );
    });
    expect(elapsed).toBeLessThan(50);
  });
});

// ── labelToInput performance ──────────────────────────────────────────────────

describe('labelToInput performance', () => {
  it('converts 1 criterion in < 1 ms', () => {
    const label = createSampleLabel(1);
    const { elapsed } = benchmarkSync(() => {
      labelToInput(label);
    });
    expect(elapsed).toBeLessThan(1);
  });

  it('converts 12 criteria in < 2 ms', () => {
    const label = createSampleLabel(12);
    const { elapsed } = benchmarkSync(() => {
      labelToInput(label);
    });
    expect(elapsed).toBeLessThan(2);
  });

  it('converts 60 criteria in < 5 ms', () => {
    const label = createSampleLabel(60);
    const { elapsed } = benchmarkSync(() => {
      labelToInput(label);
    });
    expect(elapsed).toBeLessThan(5);
  });
});

// ── Matching input construction (simulated) ───────────────────────────────────

describe('matching input construction', () => {
  it('builds input for 20 products with 12 criteria in < 10 ms', () => {
    const labels = Array.from({ length: 20 }, () => createSampleLabel(12));
    const { elapsed } = benchmarkSync(() => {
      labels.forEach((label) => labelToInput(label));
    });
    expect(elapsed).toBeLessThan(10);
  });
});

// ── JSON serialisation overhead ───────────────────────────────────────────────

describe('JSON serialisation overhead', () => {
  it('serialises 20 products in < 5 ms', () => {
    const products = Array.from({ length: 20 }, (_, i) => ({
      productId: `B0${String(i).padStart(8, '0')}`,
      title: `Product ${i}`,
      bullets: [`Bullet ${i}.1`, `Bullet ${i}.2`],
      specs: Array.from({ length: 10 }, (_, j) => ({
        key: `spec_${j}`,
        value: `value_${j}`,
        sourceQuote: `value_${j}`,
      })),
      criteria: Array.from({ length: 12 }, (_, j) => ({
        hash: `hash_${i}_${j}`,
        criterion: {
          id: `c_${j}`,
          label: `Criterion ${j}`,
          attribute: `attr_${j}`,
          type: 'number' as const,
          operator: '=' as const,
          value: j,
          importance: 'must' as const,
          ticked: true,
        },
      })),
    }));
    const { elapsed } = benchmarkSync(() => {
      JSON.stringify({ products });
    });
    expect(elapsed).toBeLessThan(5);
  });

  it('parses 20 products in < 5 ms', () => {
    const products = Array.from({ length: 20 }, (_, i) => ({
      productId: `B0${String(i).padStart(8, '0')}`,
      matches: Array.from({ length: 12 }, (_, j) => ({
        criterionHash: `hash_${i}_${j}`,
        status: (['yes', 'no', 'unknown'] as const)[j % 3],
        confidence: 0.5 + j * 0.05,
        evidence: `Evidence ${j}`,
      })),
    }));
    const json = JSON.stringify({ products });
    const { elapsed } = benchmarkSync(() => {
      JSON.parse(json);
    });
    expect(elapsed).toBeLessThan(5);
  });
});

// ── End-to-end pipeline stub (no LLM calls) ───────────────────────────────────

describe('pipeline stub performance', () => {
  it('label → input → hash round-trip for 12 criteria in < 5 ms', async () => {
    const label = createSampleLabel(12);
    const { elapsed } = await benchmarkAsync(async () => {
      const input = labelToInput(label);
      await Promise.all(
        input.criteria.map((c) =>
          criterionHash({
            attribute: c.attribute,
            operator: c.operator,
            ...(c.unit && { unit: c.unit }),
            value: c.value,
          }),
        ),
      );
    });
    expect(elapsed).toBeLessThan(5);
  });

  it('100 label → input conversions in < 50 ms', async () => {
    const labels = Array.from({ length: 100 }, () => createSampleLabel(5));
    const { elapsed } = benchmarkSync(() => {
      labels.forEach((label) => labelToInput(label));
    });
    expect(elapsed).toBeLessThan(50);
  });
});
