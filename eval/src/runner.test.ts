import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  calculateEvalMetrics,
  evaluateLabels,
  passesM5Gate,
  writeReport,
  type CriterionResult,
  type EvalResult,
} from './runner';
import { criterionHash } from './hash';
import { CategoryBundle, LabelFile, parseLabel, loadLabel } from './label';
import type { MatchProductInput } from '../../backend/supabase/functions/_shared/matching';

// Mock the backend matching module completely
const mockMatchProducts = vi.fn();
vi.mock('../../backend/supabase/functions/_shared/matching', () => ({
  matchProducts: (...args: unknown[]) => mockMatchProducts(...args),
}));

// Track original cwd for temp-dir isolation
const originalCwd = process.cwd();

// Helper to create a minimal category bundle
function createBundle(labels: CategoryBundle['labels']): CategoryBundle {
  return { category: 'Test Category', labels };
}

// Helper to create a minimal LabelFile
function createLabel(
  opts: {
    productId?: string;
    store?: 'amazon.co.uk' | 'amazon.com' | 'amazon.de';
    criteria?: Array<Partial<LabelFile['criteria'][number]>>;
  } = {},
): LabelFile {
  const pid = opts.productId ?? 'B000000001';
  return {
    store: opts.store ?? 'amazon.co.uk',
    productId: pid,
    category: 'Test Category',
    page: {
      title: 'Test Product ' + pid.slice(0, 4),
      bullets: [],
      rows: [],
    },
    criteria: (
      opts.criteria ?? [
        {
          label: 'Test Criterion',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          type: 'number' as const,
          importance: 'must' as const,
          expected: 'yes' as const,
        },
      ]
    ).map((c) => ({
      label: c.label ?? 'Test Criterion',
      attribute: c.attribute ?? 'capacity',
      operator: c.operator ?? '>=',
      value: c.value ?? 100,
      type: c.type ?? 'number',
      unit: c.unit,
      importance: c.importance ?? 'must',
      expected: c.expected ?? 'yes',
    })),
    expectedMismatch: false,
  };
}

// Helper to build config for tests (no real API calls)
const testConfig = {
  baseUrl: 'http://localhost:9999',
  apiStyle: 'openai' as const,
  model: 'mock-model',
  passes: 1,
};

function configForTest(tmpRoot: string) {
  return {
    ...testConfig,
    reportPath: path.join(tmpRoot, 'eval', 'report.md'),
  };
}

// ── Error handling tests ──────────────────────────────────────────────────────

describe('evaluateLabels error handling', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = path.join(tmpdir(), `eval-test-${randomUUID()}`);
    fs.mkdirSync(tmpRoot, { recursive: true });
    process.chdir(tmpRoot);
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    vi.restoreAllMocks();
  });

  describe('matchProducts throws', () => {
    it('throws with product ID and pass context when matchProducts rejects with Error', async () => {
      const label = createLabel({ productId: 'B0TEST001' });
      const bundles: CategoryBundle[] = [createBundle([label])];

      mockMatchProducts.mockRejectedValueOnce(new Error('Network timeout'));

      await expect(evaluateLabels(bundles, testConfig)).rejects.toThrow(
        'matchProducts failed for B0TEST001 [pass 1]: Network timeout',
      );

      const reportPath = path.join(tmpRoot, 'eval', 'report.md');
      expect(fs.existsSync(reportPath)).toBe(false);
    });

    it('throws with product ID and pass context when matchProducts rejects with Error-like', async () => {
      const label = createLabel({ productId: 'B0TEST002' });
      const bundles: CategoryBundle[] = [createBundle([label])];

      mockMatchProducts.mockRejectedValueOnce(new Error('Bad API response'));

      await expect(evaluateLabels(bundles, testConfig)).rejects.toThrow(
        'matchProducts failed for B0TEST002 [pass 1]: Bad API response',
      );
    });
  });

  describe('missing matchEntry', () => {
    it('throws when matchProducts returns empty array', async () => {
      const label = createLabel({ productId: 'B0TEST003' });
      const bundles: CategoryBundle[] = [createBundle([label])];

      mockMatchProducts.mockResolvedValueOnce([]);

      await expect(evaluateLabels(bundles, testConfig)).rejects.toThrow(
        'No matches returned for B0TEST003 [pass 1]',
      );

      const reportPath = path.join(tmpRoot, 'eval', 'report.md');
      expect(fs.existsSync(reportPath)).toBe(false);
    });

    it('throws when matchProducts returns entry with wrong productId', async () => {
      const label = createLabel({ productId: 'B0TEST004' });
      const bundles: CategoryBundle[] = [createBundle([label])];

      mockMatchProducts.mockResolvedValueOnce([
        {
          productId: 'B0WRONG001',
          matches: {},
        },
      ]);

      await expect(evaluateLabels(bundles, testConfig)).rejects.toThrow(
        'No matches returned for B0TEST004 [pass 1]',
      );
    });
  });

  describe('missing criterion result', () => {
    it('throws when match result does not contain expected criterion hash', async () => {
      const label = createLabel({ productId: 'B0TEST005' });
      const bundles: CategoryBundle[] = [createBundle([label])];

      const hash = await criterionHash({
        attribute: 'capacity',
        operator: '>=',
        value: 100,
      });

      mockMatchProducts.mockResolvedValueOnce([
        {
          productId: 'B0TEST005',
          matches: {} as Record<
            string,
            {
              criterionHash: string;
              status: string;
              confidence: number;
              evidence: string | null;
            }
          >,
        },
      ]);

      await expect(evaluateLabels(bundles, testConfig)).rejects.toThrow(
        `Criterion hash ${hash} missing from match result`,
      );

      const reportPath = path.join(tmpRoot, 'eval', 'report.md');
      expect(fs.existsSync(reportPath)).toBe(false);
    });

    it('throws when matches has partial criteria', async () => {
      const hash1 = await criterionHash({
        attribute: 'capacity',
        operator: '>=',
        value: 100,
      });
      const hash2 = await criterionHash({
        attribute: 'weight',
        operator: '>=',
        value: 50,
      });

      const label = createLabel({
        productId: 'B0TEST006',
        criteria: [
          {
            label: 'Cap',
            attribute: 'capacity',
            operator: '>=',
            value: 100,
            expected: 'yes',
          },
          {
            label: 'Weight',
            attribute: 'weight',
            operator: '>=',
            value: 50,
            expected: 'yes',
          },
        ],
      });
      const bundles: CategoryBundle[] = [createBundle([label])];

      mockMatchProducts.mockResolvedValueOnce([
        {
          productId: 'B0TEST006',
          matches: {
            [hash1]: {
              criterionHash: hash1,
              status: 'yes',
              confidence: 0.9,
              evidence: 'yes',
            },
          } as Record<
            string,
            {
              criterionHash: string;
              status: string;
              confidence: number;
              evidence: string | null;
            }
          >,
        },
      ]);

      await expect(evaluateLabels(bundles, testConfig)).rejects.toThrow(
        `Criterion hash ${hash2} missing from match result`,
      );

      const reportPath = path.join(tmpRoot, 'eval', 'report.md');
      expect(fs.existsSync(reportPath)).toBe(false);
    });
  });
});

// ── Vote/evidence isolation between records ────────────────────────────────────

describe('voting and evidence isolation', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = path.join(tmpdir(), `eval-test-${randomUUID()}`);
    fs.mkdirSync(tmpRoot, { recursive: true });
    process.chdir(tmpRoot);
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    vi.restoreAllMocks();
  });

  it('isolates votes between same productId on different stores (single pass)', async () => {
    const labelUK = createLabel({
      productId: 'B0SAME01',
      store: 'amazon.co.uk',
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'yes',
        },
      ],
    });
    const labelUS = createLabel({
      productId: 'B0SAME01',
      store: 'amazon.com',
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'no',
        },
      ],
    });

    const bundles: CategoryBundle[] = [
      createBundle([labelUK]),
      createBundle([labelUS]),
    ];

    const hash = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });

    // First call: UK product => status 'yes', evidence '200L capacity'.
    // Second call: US product => status 'no', evidence '50L capacity'.
    let callOrder = 0;
    mockMatchProducts.mockImplementation(async () => {
      callOrder++;
      return [
        {
          productId: 'B0SAME01',
          matches: {
            [hash]: {
              criterionHash: hash,
              status: callOrder === 1 ? 'yes' : 'no',
              confidence: 0.9,
              evidence: callOrder === 1 ? '200L capacity' : '50L capacity',
            },
          } as Record<
            string,
            {
              criterionHash: string;
              status: string;
              confidence: number;
              evidence: string | null;
            }
          >,
        },
      ];
    });

    const results = await evaluateLabels(bundles, configForTest(tmpRoot));

    // Should have two results — one per bundle/label
    expect(results).toHaveLength(2);

    // Find each result by store
    const ukResult = results.find((r) => r.store === 'amazon.co.uk');
    const usResult = results.find((r) => r.store === 'amazon.com');
    expect(ukResult).toBeDefined();
    expect(usResult).toBeDefined();

    // UK: expected=yes, matched yes => correct, actual=yes
    const ukCap = ukResult!.criteria.find((c) => c.criterionHash === hash);
    expect(ukCap?.status).toBe('correct');
    expect(ukCap?.actual).toBe('yes');
    expect(ukCap?.evidence).toBe('200L capacity');

    // US: expected=no, matched no => correct, actual=no
    const usCap = usResult!.criteria.find((c) => c.criterionHash === hash);
    expect(usCap?.status).toBe('correct');
    expect(usCap?.actual).toBe('no');
    expect(usCap?.evidence).toBe('50L capacity');
  });

  it('isolates votes across multiple passes (no cross-contamination)', async () => {
    const label = createLabel({
      productId: 'B0PASS01',
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'yes',
        },
      ],
    });
    const bundles: CategoryBundle[] = [createBundle([label])];

    const hash = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });

    let callCount = 0;
    mockMatchProducts.mockImplementation(async () => {
      callCount++;
      return [
        {
          productId: 'B0PASS01',
          matches: {
            [hash]: {
              criterionHash: hash,
              status: callCount === 1 ? 'yes' : 'no', // pass 1 = yes, pass 2 = no
              confidence: 0.8,
              evidence: callCount === 1 ? '200L' : '50L',
            },
          } as Record<
            string,
            {
              criterionHash: string;
              status: string;
              confidence: number;
              evidence: string | null;
            }
          >,
        },
      ];
    });

    const results = await evaluateLabels(bundles, {
      ...configForTest(tmpRoot),
      passes: 2,
    });

    const cap = results[0].criteria.find((c) => c.criterionHash === hash);
    // 1 yes + 1 no => tie-break picks 'yes' (reduce init is 'yes')
    // With same count, tie goes to 'yes' (the reduce init value)
    expect(cap?.status).toBe('correct');
    expect(cap?.actual).toBe('yes');
  });

  it('produces different actual/evidence when two different stores disagree across passes', async () => {
    const labelUK = createLabel({
      productId: 'B0DIFF01',
      store: 'amazon.co.uk',
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'yes',
        },
      ],
    });
    const labelUS = createLabel({
      productId: 'B0DIFF01',
      store: 'amazon.com',
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'no',
        },
      ],
    });

    const bundles: CategoryBundle[] = [
      createBundle([labelUK]),
      createBundle([labelUS]),
    ];

    const hash = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });

    let callCount = 0;
    mockMatchProducts.mockImplementation(async () => {
      callCount++;
      const status = callCount % 2 === 1 ? 'yes' : 'no';
      const evidence = callCount % 2 === 1 ? '200L' : '50L';
      return [
        {
          productId: 'B0DIFF01',
          matches: {
            [hash]: {
              criterionHash: hash,
              status,
              confidence: 0.9,
              evidence,
            },
          } as Record<
            string,
            {
              criterionHash: string;
              status: string;
              confidence: number;
              evidence: string | null;
            }
          >,
        },
      ];
    });

    const results = await evaluateLabels(bundles, {
      ...configForTest(tmpRoot),
      passes: 2,
    });

    expect(results).toHaveLength(2);
    const ukResult = results.find((r) => r.store === 'amazon.co.uk');
    const usResult = results.find((r) => r.store === 'amazon.com');

    // UK accumulates calls 1(yes) + 3(yes) = yes/200L; US accumulates calls 2(no) + 4(no) = no/50L.
    // Bundle-level isolation keeps stores separate.
    const ukCap = ukResult!.criteria.find((c) => c.criterionHash === hash);
    const usCap = usResult!.criteria.find((c) => c.criterionHash === hash);

    expect(ukCap?.actual).toBe('yes');
    expect(usCap?.actual).toBe('no');
    expect(ukCap?.evidence).toBe('200L');
    expect(usCap?.evidence).toBe('50L');
  });

  it('isolates duplicate label records with identical store/productId/hash but opposite results', async () => {
    // Two labels with same product, same store, same criterion hash but opposite matches.
    const labelA = createLabel({
      productId: 'BDUP01',
      store: 'amazon.co.uk' as const,
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'yes',
        },
      ],
    });
    const labelB = createLabel({
      productId: 'BDUP01',
      store: 'amazon.co.uk' as const,
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'no',
        },
      ],
    });

    const bundles: CategoryBundle[] = [createBundle([labelA, labelB])];

    const hash = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });

    mockMatchProducts
      .mockResolvedValueOnce([
        {
          productId: 'BDUP01',
          matches: {
            [hash]: {
              criterionHash: hash,
              status: 'yes',
              confidence: 0.8,
              evidence: 'matched 100 >= 100',
            },
          },
        },
      ])
      .mockResolvedValueOnce([
        {
          productId: 'BDUP01',
          matches: {
            [hash]: {
              criterionHash: hash,
              status: 'no',
              confidence: 0.7,
              evidence: 'does not match',
            },
          },
        },
      ]);

    const results = await evaluateLabels(bundles, configForTest(tmpRoot));

    // Each label produces its own result entry (2 labels → 2 results),
    // both with same productId/store — isolation by bundle identity is verified.
    expect(results).toHaveLength(2);

    const resultA = results.find((r) => r.productId === 'BDUP01')!;
    const resultB = results.find((_, i) => i !== results.indexOf(resultA))!;

    // Criterion A: expected=yes, actual=yes → correct
    const capA = resultA.criteria.find((c) => c.criterionHash === hash);
    expect(capA?.status).toBe('correct');
    expect(capA?.actual).toBe('yes');
    expect(capA?.evidence).toBe('matched 100 >= 100');

    // Criterion B: expected=no, actual=no → correct
    const capB = resultB.criteria.find((c) => c.criterionHash === hash);
    expect(capB?.status).toBe('correct');
    expect(capB?.actual).toBe('no');
    expect(capB?.evidence).toBe('does not match');
  });
});

// ── Successful evaluation path ──────────────────────────────────────────────────

describe('successful evaluation', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = path.join(tmpdir(), `eval-test-${randomUUID()}`);
    fs.mkdirSync(tmpRoot, { recursive: true });
    process.chdir(tmpRoot);
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    vi.restoreAllMocks();
  });

  it('does not send expected label values to matcher and returns correct results', async () => {
    const label = createLabel({
      productId: 'B0SUCCESS01',
      criteria: [
        {
          label: 'Cap',
          attribute: 'capacity',
          operator: '>=',
          value: 100,
          expected: 'yes',
        },
        {
          label: 'Weight',
          attribute: 'weight',
          operator: '>=',
          value: 50,
          expected: 'no',
        },
      ],
    });
    const bundles: CategoryBundle[] = [createBundle([label])];

    const capHash = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });
    const weightHash = await criterionHash({
      attribute: 'weight',
      operator: '>=',
      value: 50,
    });

    mockMatchProducts.mockResolvedValueOnce([
      {
        productId: 'B0SUCCESS01',
        matches: {
          [capHash]: {
            criterionHash: capHash,
            status: 'yes',
            confidence: 0.9,
            evidence: 'Capacity 200L',
          },
          [weightHash]: {
            criterionHash: weightHash,
            status: 'no',
            confidence: 0.8,
            evidence: 'Weight only 30kg',
          },
        } as Record<
          string,
          {
            criterionHash: string;
            status: string;
            confidence: number;
            evidence: string | null;
          }
        >,
      },
    ]);

    const reportPath = path.join(tmpRoot, 'eval', 'report.md');
    const results = await evaluateLabels(bundles, configForTest(tmpRoot));

    // Assert matcher was called
    expect(mockMatchProducts).toHaveBeenCalledTimes(1);

    // Inspect input sent to matcher — confirm no expected/expectedMismatch leaked
    const input = mockMatchProducts.mock.calls[0]![0] as MatchProductInput[];
    expect(input).toHaveLength(1);
    expect(input[0].productId).toBe('B0SUCCESS01');
    expect(input[0].criteria).toHaveLength(2);
    const inputJson = JSON.stringify(input[0]);
    expect(inputJson).not.toContain('expected');
    expect(inputJson).not.toContain('expectedMismatch');

    expect(results).toHaveLength(1);
    const caps = results[0].criteria.find((c) => c.criterionHash === capHash);
    expect(caps?.status).toBe('correct');
    expect(caps?.actual).toBe('yes');
    const wts = results[0].criteria.find((c) => c.criterionHash === weightHash);
    expect(wts?.status).toBe('correct');
    expect(wts?.actual).toBe('no');

    expect(fs.existsSync(reportPath)).toBe(true);
  });
});

// ── Report tests ────────────────────────────────────────────────────────────────

function makeM5Results(
  productCount: number,
  falseFlagCategory?: string,
): EvalResult[] {
  const categories = ['A', 'B', 'C', 'D', 'E', 'F'];
  const categoryCounts = new Map(categories.map((category) => [category, 0]));
  return Array.from({ length: productCount }, (_, index) => {
    const category = categories[index % categories.length];
    const categoryIndex = categoryCounts.get(category) ?? 0;
    categoryCounts.set(category, categoryIndex + 1);
    const falseFlag = category === falseFlagCategory && categoryIndex === 0;
    const criteria: CriterionResult[] = [
      {
        criterionHash: `no-${index}`,
        status: 'correct',
        expected: 'no',
        actual: 'no',
        confidence: 0.95,
        evidence: '',
        passes: [],
      },
    ];
    if (categoryIndex < 20) {
      criteria.push({
        criterionHash: `yes-${index}`,
        status: falseFlag ? 'incorrect' : 'correct',
        expected: 'yes',
        actual: falseFlag ? 'no' : 'yes',
        confidence: 0.95,
        evidence: '',
        passes: [],
      });
    }
    return {
      productId: `product-${index}`,
      category,
      title: `Product ${index}`,
      store: 'amazon.co.uk',
      criteria,
    };
  });
}

describe('writeReport', () => {
  it('generates markdown report with metrics', () => {
    const results: CriterionResult[] = [
      {
        criterionHash: 'abc123',
        status: 'correct',
        expected: 'yes',
        actual: 'yes',
        confidence: 0.9,
        evidence: 'Confirmed by bullet',
      },
    ];
    const report = writeReport([
      {
        productId: 'B000000001',
        category: 'Test',
        title: 'Test Product',
        store: 'amazon.co.uk',
        criteria: results,
      },
    ]);
    expect(report).toContain('# ShopSift Eval Report');
    expect(report).toContain('## Summary');
    expect(report).toContain('| Metric | Value |');
  });

  it('returns 100% accuracy when all correct', () => {
    const report = writeReport([
      {
        productId: 'B000000001',
        category: 'Test',
        title: 'Product',
        store: 'amazon.co.uk',
        criteria: [
          {
            criterionHash: 'abc',
            status: 'correct',
            expected: 'yes',
            actual: 'yes',
            confidence: 1,
            evidence: '',
          },
        ],
      },
    ]);
    expect(report).toContain('100%');
    expect(report).toContain('✅');
  });

  it('returns 0% accuracy when all incorrect', () => {
    const report = writeReport([
      {
        productId: 'B000000001',
        category: 'Test',
        title: 'Product',
        store: 'amazon.co.uk',
        criteria: [
          {
            criterionHash: 'abc',
            status: 'incorrect',
            expected: 'yes',
            actual: 'no',
            confidence: 0.5,
            evidence: '',
          },
        ],
      },
    ]);
    expect(report).toContain('0%');
  });

  it('excludes skipped from accuracy calculation (skipped-only = 0%)', () => {
    const report = writeReport([
      {
        productId: 'B000000001',
        category: 'Test',
        title: 'Product',
        store: 'amazon.co.uk',
        criteria: [
          {
            criterionHash: 'abc',
            status: 'skipped',
            expected: 'unknown',
            actual: null,
            confidence: 0,
            evidence: '',
          },
        ],
      },
    ]);
    expect(report).toContain('0%');
  });

  it('counts criteria breakdown correctly', () => {
    const report = writeReport([
      {
        productId: 'B000000001',
        category: 'Test',
        title: 'Product',
        store: 'amazon.co.uk',
        criteria: [
          {
            criterionHash: 'a',
            status: 'correct',
            expected: 'yes',
            actual: 'yes',
            confidence: 1,
            evidence: '',
          },
          {
            criterionHash: 'b',
            status: 'correct',
            expected: 'no',
            actual: 'no',
            confidence: 0.8,
            evidence: '',
          },
          {
            criterionHash: 'c',
            status: 'incorrect',
            expected: 'yes',
            actual: 'no',
            confidence: 0.7,
            evidence: '',
          },
          {
            criterionHash: 'd',
            status: 'skipped',
            expected: 'unknown',
            actual: null,
            confidence: 0,
            evidence: '',
          },
        ],
      },
    ]);
    expect(report).toContain('| Correct | 2 |');
    expect(report).toContain('| Incorrect | 1 |');
    expect(report).toContain('| Skipped | 1 |');
    expect(report).toContain('| **Total** | **4** |');
  });

  it('reports confidence-threshold sweeps and disables flags for failing categories', () => {
    const report = writeReport(makeM5Results(300, 'A'), 0.9);

    expect(report).toContain('False-flag rate @ 0.90');
    expect(report).toContain('## Mismatch Thresholds');
    expect(report).toContain('| A | 0.90 | 51 | 98% | 5% | no |');
    expect(report).toContain(
      '| A | 70 | 69/70 | 99% | 98% | 5% | fail | disabled |',
    );
  });
});

describe('M5 gate', () => {
  it('requires 300 evaluated listings and passing metrics in all six categories', () => {
    expect(passesM5Gate(300, makeM5Results(300))).toBe(true);
    expect(passesM5Gate(299, makeM5Results(299))).toBe(false);
    expect(passesM5Gate(300, makeM5Results(300, 'A'))).toBe(false);
  });

  it('fails when the false-flag rate is exactly 5%', () => {
    const results = makeM5Results(300, 'A');
    const metrics = calculateEvalMetrics(
      results.filter((result) => result.category === 'A'),
    );

    expect(metrics.falseFlagRate).toBe(0.05);
    expect(passesM5Gate(300, results)).toBe(false);
  });

  it('does not pass categories without positive labels', () => {
    const results = makeM5Results(300).map((result) => ({
      ...result,
      criteria: result.criteria.filter(
        (criterion) => criterion.expected === 'no',
      ),
    }));

    expect(passesM5Gate(300, results)).toBe(false);
    expect(writeReport(results)).toContain(
      '| A | 0.70 | 50 | 100% | 0% | no |',
    );
  });
});

// ── Hash determinism ────────────────────────────────────────────────────────────

describe('parseLabel store parsing', () => {
  it('parses amazon.de store from PAND prefix', async () => {
    const labelPath = path.join(__dirname, '../labels/cookware/PAND0001.json');
    const label = loadLabel(labelPath);
    expect(label.store).toBe('amazon.de');
    expect(label.store).not.toBe('amazon.com');
  });
});

describe('criterionHash determinism', () => {
  it('produces the same hash for identical criterion fields', async () => {
    const h1 = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });
    const h2 = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });
    expect(h1).toBe(h2);
    expect(h1.length).toBeGreaterThan(0);
  });

  it('produces different hashes for different criterion fields', async () => {
    const h1 = await criterionHash({
      attribute: 'capacity',
      operator: '>=',
      value: 100,
    });
    const h2 = await criterionHash({
      attribute: 'weight',
      operator: '>=',
      value: 100,
    });
    expect(h1).not.toBe(h2);
  });
});
